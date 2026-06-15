import { and, eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { itemIdentities, trackedItems } from '@/db/schema';

import type { IngestedEvent } from '../types';
import { normalizeText } from '../normalize';
import { upsertItemEvent } from '../upsertEvents';

type GoogleBooksVolume = {
  id: string;
  volumeInfo?: {
    title?: string;
    authors?: string[];
    publishedDate?: string; // YYYY | YYYY-MM-DD | YYYY-MM
    description?: string;
    infoLink?: string;
  };
};

type GoogleBooksSearchResponse = {
  items?: GoogleBooksVolume[];
};

function parsePublishedDate(dateOnly: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return new Date(`${dateOnly}T00:00:00Z`);
  if (/^\d{4}-\d{2}$/.test(dateOnly)) return new Date(`${dateOnly}-01T00:00:00Z`);
  if (/^\d{4}$/.test(dateOnly)) return new Date(`${dateOnly}-01-01T00:00:00Z`);
  return null;
}

async function googleBooksGet<T>(url: string) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

async function resolveVolumeIdByTitle(title: string) {
  const q = `intitle:${JSON.stringify(title)}`;
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(
    q,
  )}&maxResults=5`;
  const json = await googleBooksGet<GoogleBooksSearchResponse>(url);
  const top = json?.items?.[0];
  return top?.id ?? null;
}

async function fetchVolume(volumeId: string) {
  const url = `https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(volumeId)}`;
  return googleBooksGet<GoogleBooksVolume>(url);
}

export async function ingestBookTrackedItem(params: {
  userId: string;
  trackedItemId: string;
}) {
  const item = await db
    .select({
      id: trackedItems.id,
      userId: trackedItems.userId,
      type: trackedItems.type,
      displayName: trackedItems.displayName,
    })
    .from(trackedItems)
    .where(and(eq(trackedItems.id, params.trackedItemId), eq(trackedItems.userId, params.userId)))
    .limit(1);

  if (!item.length) return;
  const it = item[0]!;
  if (it.type !== 'book') return;

  const identity = await db
    .select({ providerEntityId: itemIdentities.providerEntityId })
    .from(itemIdentities)
    .where(and(eq(itemIdentities.trackedItemId, it.id), eq(itemIdentities.provider, 'googlebooks')))
    .limit(1);

  let volumeId: string | null = identity[0]?.providerEntityId ?? null;
  if (!volumeId) {
    volumeId = await resolveVolumeIdByTitle(it.displayName);
    if (!volumeId) return;

    await db
      .insert(itemIdentities)
      .values({
        id: crypto.randomUUID(),
        trackedItemId: it.id,
        provider: 'googlebooks',
        providerEntityId: volumeId,
        normalizedName: normalizeText(it.displayName),
        metadataJson: null,
      })
      .onConflictDoNothing();
  }

  const volume = await fetchVolume(volumeId);
  if (!volume?.volumeInfo?.title) return;

  const vi = volume.volumeInfo;
  const publishedDate = vi.publishedDate?.trim() ?? null;
  const date = publishedDate ? parsePublishedDate(publishedDate) : null;
  const now = new Date();
  const upcoming = date ? date.getTime() > now.getTime() : false;

  const authors = vi.authors?.length ? vi.authors.join(', ') : null;
  const title = authors
    ? `${vi.title} — ${authors}`
    : (vi.title ?? it.displayName);

  const ev: IngestedEvent = {
    eventType: upcoming ? 'book_upcoming' : 'book_released',
    title,
    summary: publishedDate
      ? upcoming
        ? `Publishes on ${publishedDate}.`
        : `Published (${publishedDate}).`
      : 'Publication date unknown.',
    eventDate: date,
    sourceEntityId: volume.id,
    sourceUrl: vi.infoLink ?? `https://books.google.com/books?id=${encodeURIComponent(volume.id)}`,
    rawKey: `googlebooks:${volume.id}:${publishedDate ?? 'no-date'}`,
    canonicalKeyParts: {
      volumeId: volume.id,
      publishedDate,
      bucket: upcoming ? 'upcoming' : 'released',
    },
  };

  await upsertItemEvent({ trackedItemId: it.id, provider: 'googlebooks', event: ev });
}

