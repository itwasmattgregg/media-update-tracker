import { and, eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { events } from '@/db/schema';

import { sha256Hex } from './hash';
import { normalizeText, normalizeUrl } from './normalize';
import type { IngestedEvent } from './types';

function canonicalPayloadKey(input: IngestedEvent) {
  const parts: Record<string, unknown> = {
    eventType: input.eventType,
    title: normalizeText(input.title),
    date: input.eventDate ? input.eventDate.toISOString() : null,
    url: input.sourceUrl ? normalizeUrl(input.sourceUrl) : null,
    ...input.canonicalKeyParts,
  };

  return JSON.stringify(parts, Object.keys(parts).sort());
}

export async function upsertItemEvent(params: {
  trackedItemId: string;
  sourceId?: string | null;
  provider?: string | null;
  event: IngestedEvent;
}) {
  const now = new Date();
  const canonicalHash = sha256Hex(
    `${params.trackedItemId}|${canonicalPayloadKey(params.event)}`,
  );

  const rawHash = params.event.rawKey
    ? sha256Hex(`${params.provider ?? 'unknown'}|${params.event.rawKey}`)
    : null;

  await db
    .insert(events)
    .values({
      id: crypto.randomUUID(),
      trackedItemId: params.trackedItemId,
      eventType: params.event.eventType,
      eventDate: params.event.eventDate ?? null,
      title: params.event.title,
      summary: params.event.summary ?? null,
      sourceId: params.sourceId ?? null,
      sourceEntityId: params.event.sourceEntityId ?? null,
      sourceUrl: params.event.sourceUrl ? normalizeUrl(params.event.sourceUrl) : null,
      rawHash,
      canonicalHash,
      firstSeenAt: now,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: [events.trackedItemId, events.canonicalHash],
      set: {
        lastSeenAt: now,
        // Keep title/summary reasonably fresh in case the source edits them.
        title: params.event.title,
        summary: params.event.summary ?? null,
        eventDate: params.event.eventDate ?? null,
        sourceId: params.sourceId ?? null,
        sourceEntityId: params.event.sourceEntityId ?? null,
        sourceUrl: params.event.sourceUrl ? normalizeUrl(params.event.sourceUrl) : null,
        rawHash,
      },
      where: and(eq(events.trackedItemId, params.trackedItemId), eq(events.canonicalHash, canonicalHash)),
    });
}

