import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [uniqueIndex('users_email_unique').on(t.email)],
);

export const userLocations = sqliteTable('user_locations', {
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' })
    .primaryKey(),
  city: text('city').notNull(),
  region: text('region'),
  country: text('country').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const trackedItems = sqliteTable(
  'tracked_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(), // band | tv | movie | book
    displayName: text('display_name').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    archivedAt: integer('archived_at', { mode: 'timestamp_ms' }),
  },
  (t) => [index('tracked_items_user_idx').on(t.userId)],
);

export const itemIdentities = sqliteTable(
  'item_identities',
  {
    id: text('id').primaryKey(),
    trackedItemId: text('tracked_item_id')
      .notNull()
      .references(() => trackedItems.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // tmdb | musicbrainz | bandsintown | rss | scrape | ...
    providerEntityId: text('provider_entity_id').notNull(),
    normalizedName: text('normalized_name').notNull(),
    metadataJson: text('metadata_json'), // JSON string (keep SQLite/Postgres portable)
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index('item_identities_tracked_item_idx').on(t.trackedItemId),
    uniqueIndex('item_identities_unique').on(
      t.trackedItemId,
      t.provider,
      t.providerEntityId,
    ),
  ],
);

export const itemSources = sqliteTable(
  'item_sources',
  {
    id: text('id').primaryKey(),
    trackedItemId: text('tracked_item_id')
      .notNull()
      .references(() => trackedItems.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // api | rss | ics | scrape
    provider: text('provider'), // bandsintown | tmdb | instagram | custom | ...
    url: text('url').notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    configJson: text('config_json'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index('item_sources_tracked_item_idx').on(t.trackedItemId),
    uniqueIndex('item_sources_unique').on(t.trackedItemId, t.url),
  ],
);

export const events = sqliteTable(
  'events',
  {
    id: text('id').primaryKey(),
    trackedItemId: text('tracked_item_id')
      .notNull()
      .references(() => trackedItems.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    eventDate: integer('event_date', { mode: 'timestamp_ms' }),
    title: text('title').notNull(),
    summary: text('summary'),

    sourceId: text('source_id').references(() => itemSources.id, {
      onDelete: 'set null',
    }),
    sourceEntityId: text('source_entity_id'),
    sourceUrl: text('source_url'),

    rawHash: text('raw_hash'),
    canonicalHash: text('canonical_hash').notNull(),

    firstSeenAt: integer('first_seen_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index('events_tracked_item_idx').on(t.trackedItemId),
    index('events_tracked_item_date_idx').on(t.trackedItemId, t.eventDate),
    uniqueIndex('events_canonical_unique').on(t.trackedItemId, t.canonicalHash),
  ],
);

export const eventStates = sqliteTable(
  'event_states',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    seenAt: integer('seen_at', { mode: 'timestamp_ms' }),
    dismissedAt: integer('dismissed_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.eventId] }),
    index('event_states_event_idx').on(t.eventId),
  ],
);

export const itemSnapshots = sqliteTable('item_snapshots', {
  trackedItemId: text('tracked_item_id')
    .notNull()
    .references(() => trackedItems.id, { onDelete: 'cascade' })
    .primaryKey(),
  computedStatusJson: text('computed_status_json').notNull(),
  computedAt: integer('computed_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const jobRuns = sqliteTable(
  'job_runs',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(), // weekly_ingest
    startedAt: integer('started_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
    status: text('status').notNull(), // running | ok | error
    summaryJson: text('summary_json'),
    error: text('error'),
  },
  (t) => [index('job_runs_kind_started_idx').on(t.kind, t.startedAt)],
);

export const jobRunItems = sqliteTable(
  'job_run_items',
  {
    id: text('id').primaryKey(),
    jobRunId: text('job_run_id')
      .notNull()
      .references(() => jobRuns.id, { onDelete: 'cascade' }),
    trackedItemId: text('tracked_item_id').references(() => trackedItems.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull(), // ok | error | skipped
    elapsedMs: integer('elapsed_ms').notNull(),
    error: text('error'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index('job_run_items_job_idx').on(t.jobRunId),
    index('job_run_items_tracked_item_idx').on(t.trackedItemId),
  ],
);

