'use server';

import { revalidatePath } from 'next/cache';

import {
  addItemIdentity,
  addItemSource,
  createTrackedItem,
  deleteTrackedItem,
  getOrCreateDemoUserId,
  markEventSeen,
  markEventUnseen,
  upsertLocation,
} from '@/db/queries';

export async function saveLocation(formData: FormData) {
  const userId = await getOrCreateDemoUserId();
  const city = String(formData.get('city') ?? '').trim();
  const region = String(formData.get('region') ?? '').trim();
  const country = String(formData.get('country') ?? '').trim();

  if (!city || !country) return;

  await upsertLocation(userId, {
    city,
    region: region || null,
    country,
  });
  revalidatePath('/');
}

export async function addTrackedItem(formData: FormData) {
  const userId = await getOrCreateDemoUserId();
  const type = String(formData.get('type') ?? '').trim();
  const displayName = String(formData.get('displayName') ?? '').trim();

  if (!type || !displayName) return;

  await createTrackedItem(userId, { type, displayName });
  revalidatePath('/');
}

export async function runIngestNow() {
  // Dynamic import keeps the heavy ingest/SQLite graph out of page module evaluation
  // during `next build` (static import here breaks Fly/Docker builds).
  const { runWeeklyIngest } = await import('@/ingest/runWeeklyIngest');
  await runWeeklyIngest();
  revalidatePath('/');
}

export async function removeTrackedItem(formData: FormData) {
  const userId = await getOrCreateDemoUserId();
  const trackedItemId = String(formData.get('trackedItemId') ?? '').trim();
  if (!trackedItemId) return;

  await deleteTrackedItem(userId, trackedItemId);
  revalidatePath('/');
}

export async function addSource(formData: FormData) {
  const userId = await getOrCreateDemoUserId();
  const trackedItemId = String(formData.get('trackedItemId') ?? '').trim();
  const kind = String(formData.get('kind') ?? '').trim();
  const url = String(formData.get('url') ?? '').trim();

  if (!trackedItemId || !kind || !url) return;

  const provider = kind === 'rss' ? 'rss' : kind === 'ics' ? 'ics' : 'scrape';
  await addItemSource(userId, trackedItemId, { kind, url, provider });
  revalidatePath('/');
}

export async function addIdentity(formData: FormData) {
  const userId = await getOrCreateDemoUserId();
  const trackedItemId = String(formData.get('trackedItemId') ?? '').trim();
  const provider = String(formData.get('provider') ?? '').trim();
  const providerEntityId = String(formData.get('providerEntityId') ?? '').trim();
  const normalizedName = String(formData.get('normalizedName') ?? '').trim();

  if (!trackedItemId || !provider || !providerEntityId || !normalizedName) return;

  await addItemIdentity(userId, trackedItemId, {
    provider,
    providerEntityId,
    normalizedName,
    metadataJson: null,
  });
  revalidatePath(`/items/${trackedItemId}`);
}

export async function setEventSeen(formData: FormData) {
  const userId = await getOrCreateDemoUserId();
  const eventId = String(formData.get('eventId') ?? '').trim();
  const trackedItemId = String(formData.get('trackedItemId') ?? '').trim();
  if (!eventId) return;
  await markEventSeen(userId, eventId);
  revalidatePath('/');
  if (trackedItemId) revalidatePath(`/items/${trackedItemId}`);
}

export async function setEventUnseen(formData: FormData) {
  const userId = await getOrCreateDemoUserId();
  const eventId = String(formData.get('eventId') ?? '').trim();
  const trackedItemId = String(formData.get('trackedItemId') ?? '').trim();
  if (!eventId) return;
  await markEventUnseen(userId, eventId);
  revalidatePath('/');
  if (trackedItemId) revalidatePath(`/items/${trackedItemId}`);
}

