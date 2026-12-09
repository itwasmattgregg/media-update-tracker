import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { connection } from 'next/server';

import { db } from './client';
import { defaultApiSourcesForType } from './defaultSources';

import {
  eventStates,
  events,
  itemIdentities,
  itemSources,
  jobRunItems,
  jobRuns,
  trackedItems,
  userLocations,
  users,
} from './schema';

const DEMO_USER_ID = 'demo-user';

export async function ensureDemoUserId() {
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, DEMO_USER_ID))
    .limit(1);

  if (existing.length) return existing[0]!.id;

  await db.insert(users).values({ id: DEMO_USER_ID, email: null });
  return DEMO_USER_ID;
}

export async function getOrCreateDemoUserId() {
  // better-sqlite3 queries finish during prerender; wait for a real request
  // so `next build` (e.g. Docker/Fly) does not require a migrated DB.
  // Do not catch connection() — Next uses that signal to skip build-time DB access.
  await connection();
  return ensureDemoUserId();
}

export async function getLocation(userId: string) {
  const rows = await db
    .select()
    .from(userLocations)
    .where(eq(userLocations.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}

export async function upsertLocation(
  userId: string,
  input: { city: string; region?: string | null; country: string },
) {
  const now = new Date();

  await db
    .insert(userLocations)
    .values({
      userId,
      city: input.city,
      region: input.region ?? null,
      country: input.country,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userLocations.userId,
      set: {
        city: input.city,
        region: input.region ?? null,
        country: input.country,
        updatedAt: now,
      },
    });
}

export async function listTrackedItems(userId: string) {
  return db
    .select()
    .from(trackedItems)
    .where(and(eq(trackedItems.userId, userId), isNull(trackedItems.archivedAt)))
    .orderBy(desc(trackedItems.createdAt));
}

async function insertDefaultSources(trackedItemId: string, type: string) {
  const defaults = defaultApiSourcesForType(type);
  for (const src of defaults) {
    await db
      .insert(itemSources)
      .values({
        id: crypto.randomUUID(),
        trackedItemId,
        kind: src.kind,
        provider: src.provider,
        url: src.url,
        enabled: true,
        configJson: null,
      })
      .onConflictDoNothing();
  }
}

export async function createTrackedItem(
  userId: string,
  input: { type: string; displayName: string },
) {
  const id = crypto.randomUUID();
  await db.insert(trackedItems).values({
    id,
    userId,
    type: input.type,
    displayName: input.displayName,
  });
  await insertDefaultSources(id, input.type);
  return id;
}

/** Backfill built-in API sources for items created before defaults existed. */
export async function ensureDefaultSourcesForUser(userId: string) {
  const items = await db
    .select({ id: trackedItems.id, type: trackedItems.type })
    .from(trackedItems)
    .where(and(eq(trackedItems.userId, userId), isNull(trackedItems.archivedAt)));

  for (const item of items) {
    await insertDefaultSources(item.id, item.type);
  }
}

export async function listItemSources(userId: string, trackedItemId: string) {
  // Note: userId is checked via join on tracked_items to avoid leaking sources across users.
  return db
    .select({
      id: itemSources.id,
      trackedItemId: itemSources.trackedItemId,
      kind: itemSources.kind,
      provider: itemSources.provider,
      url: itemSources.url,
      enabled: itemSources.enabled,
      configJson: itemSources.configJson,
      createdAt: itemSources.createdAt,
    })
    .from(itemSources)
    .innerJoin(trackedItems, eq(itemSources.trackedItemId, trackedItems.id))
    .where(and(eq(trackedItems.userId, userId), eq(trackedItems.id, trackedItemId)))
    .orderBy(desc(itemSources.createdAt));
}

export async function listItemIdentities(userId: string, trackedItemId: string) {
  return db
    .select({
      id: itemIdentities.id,
      provider: itemIdentities.provider,
      providerEntityId: itemIdentities.providerEntityId,
      normalizedName: itemIdentities.normalizedName,
      metadataJson: itemIdentities.metadataJson,
      createdAt: itemIdentities.createdAt,
    })
    .from(itemIdentities)
    .innerJoin(trackedItems, eq(itemIdentities.trackedItemId, trackedItems.id))
    .where(and(eq(trackedItems.userId, userId), eq(trackedItems.id, trackedItemId)))
    .orderBy(desc(itemIdentities.createdAt));
}

export async function addItemIdentity(
  userId: string,
  trackedItemId: string,
  input: {
    provider: string;
    providerEntityId: string;
    normalizedName: string;
    metadataJson?: string | null;
  },
) {
  const owned = await db
    .select({ id: trackedItems.id })
    .from(trackedItems)
    .where(and(eq(trackedItems.id, trackedItemId), eq(trackedItems.userId, userId)))
    .limit(1);
  if (!owned.length) return null;

  const id = crypto.randomUUID();
  await db
    .insert(itemIdentities)
    .values({
      id,
      trackedItemId,
      provider: input.provider,
      providerEntityId: input.providerEntityId,
      normalizedName: input.normalizedName,
      metadataJson: input.metadataJson ?? null,
    })
    .onConflictDoNothing();
  return id;
}

export async function addItemSource(
  userId: string,
  trackedItemId: string,
  input: {
    kind: string;
    provider?: string | null;
    url: string;
    enabled?: boolean;
    configJson?: string | null;
  },
) {
  const id = crypto.randomUUID();

  // Ensure the item belongs to the user.
  const owned = await db
    .select({ id: trackedItems.id })
    .from(trackedItems)
    .where(and(eq(trackedItems.id, trackedItemId), eq(trackedItems.userId, userId)))
    .limit(1);
  if (!owned.length) return null;

  await db.insert(itemSources).values({
    id,
    trackedItemId,
    kind: input.kind,
    provider: input.provider ?? null,
    url: input.url,
    enabled: input.enabled ?? true,
    configJson: input.configJson ?? null,
  });
  return id;
}

export async function updateItemSourceConfig(
  userId: string,
  sourceId: string,
  configJson: string | null,
) {
  const owned = await db
    .select({ id: itemSources.id })
    .from(itemSources)
    .innerJoin(trackedItems, eq(itemSources.trackedItemId, trackedItems.id))
    .where(and(eq(trackedItems.userId, userId), eq(itemSources.id, sourceId)))
    .limit(1);
  if (!owned.length) return;

  await db.update(itemSources).set({ configJson }).where(eq(itemSources.id, sourceId));
}

export async function deleteTrackedItem(userId: string, trackedItemId: string) {
  // Single delete; DB enforces cascading cleanup.
  await db.transaction(async (tx) => {
    await tx
      .delete(trackedItems)
      .where(and(eq(trackedItems.id, trackedItemId), eq(trackedItems.userId, userId)));
  });
}

export async function getTrackedItem(userId: string, trackedItemId: string) {
  const rows = await db
    .select()
    .from(trackedItems)
    .where(and(eq(trackedItems.id, trackedItemId), eq(trackedItems.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function listItemEvents(userId: string, trackedItemId: string) {
  // Ownership enforced by join to tracked_items.
  return db
    .select({
      id: events.id,
      trackedItemId: events.trackedItemId,
      eventType: events.eventType,
      eventDate: events.eventDate,
      title: events.title,
      summary: events.summary,
      sourceUrl: events.sourceUrl,
      firstSeenAt: events.firstSeenAt,
      lastSeenAt: events.lastSeenAt,
      seenAt: eventStates.seenAt,
    })
    .from(events)
    .innerJoin(trackedItems, eq(events.trackedItemId, trackedItems.id))
    .leftJoin(
      eventStates,
      and(eq(eventStates.eventId, events.id), eq(eventStates.userId, userId)),
    )
    .where(and(eq(trackedItems.userId, userId), eq(trackedItems.id, trackedItemId)))
    .orderBy(
      // Prefer events with a date; otherwise fall back to lastSeenAt
      desc(sql`coalesce(${events.eventDate}, ${events.lastSeenAt})`),
      desc(events.lastSeenAt),
    );
}

export async function countUnseenEvents(userId: string, trackedItemId: string) {
  const rows = await db
    .select({ c: sql<number>`count(*)`.as('c') })
    .from(events)
    .innerJoin(trackedItems, eq(events.trackedItemId, trackedItems.id))
    .leftJoin(
      eventStates,
      and(eq(eventStates.eventId, events.id), eq(eventStates.userId, userId)),
    )
    .where(
      and(
        eq(trackedItems.userId, userId),
        eq(trackedItems.id, trackedItemId),
        isNull(eventStates.seenAt),
      ),
    );
  return Number(rows[0]?.c ?? 0);
}

export async function markEventSeen(userId: string, eventId: string) {
  const now = new Date();
  await db
    .insert(eventStates)
    .values({ userId, eventId, seenAt: now, dismissedAt: null })
    .onConflictDoUpdate({
      target: [eventStates.userId, eventStates.eventId],
      set: { seenAt: now, dismissedAt: null },
    });
}

export async function markEventUnseen(userId: string, eventId: string) {
  await db
    .insert(eventStates)
    .values({ userId, eventId, seenAt: null, dismissedAt: null })
    .onConflictDoUpdate({
      target: [eventStates.userId, eventStates.eventId],
      set: { seenAt: null, dismissedAt: null },
    });
}

export async function getLatestJobRun(kind: string) {
  const rows = await db
    .select()
    .from(jobRuns)
    .where(eq(jobRuns.kind, kind))
    .orderBy(desc(jobRuns.startedAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function listJobRunItems(jobRunId: string) {
  return db
    .select()
    .from(jobRunItems)
    .where(eq(jobRunItems.jobRunId, jobRunId))
    .orderBy(desc(jobRunItems.createdAt));
}

