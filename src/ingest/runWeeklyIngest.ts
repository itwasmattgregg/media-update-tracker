import { desc, eq, isNull } from 'drizzle-orm';

import { db } from '@/db/client';
import { jobRunItems, jobRuns, trackedItems } from '@/db/schema';
import { getOrCreateDemoUserId } from '@/db/queries';
import { ingestSourcesForTrackedItem } from '@/ingest/ingestSourcesForItem';
import { ingestBandTrackedItem } from '@/ingest/providers/band';
import { ingestBookTrackedItem } from '@/ingest/providers/books';
import { ingestTmdbTrackedItem } from '@/ingest/providers/tmdb';

export type WeeklyIngestSummary = {
  jobRunId: string;
  itemCount: number;
  errorCount: number;
  elapsedMs: number;
  tmdbConfigured: boolean;
};

function log(payload: Record<string, unknown>) {
  console.log(JSON.stringify(payload, null, 2));
}

export async function runWeeklyIngest(options?: {
  envFile?: string;
  envFileExists?: boolean;
}): Promise<WeeklyIngestSummary> {
  const startedAt = Date.now();
  const userId = await getOrCreateDemoUserId();
  const jobRunId = crypto.randomUUID();
  const tmdbConfigured = Boolean(process.env.TMDB_API_KEY?.trim());

  await db.insert(jobRuns).values({
    id: jobRunId,
    kind: 'weekly_ingest',
    status: 'running',
    startedAt: new Date(),
    summaryJson: null,
    error: null,
  });

  const items = await db
    .select({
      id: trackedItems.id,
      type: trackedItems.type,
      displayName: trackedItems.displayName,
    })
    .from(trackedItems)
    .where(isNull(trackedItems.archivedAt))
    .orderBy(desc(trackedItems.createdAt));

  log({
    msg: 'weekly_ingest_start',
    itemCount: items.length,
    envFile: options?.envFile,
    envFileExists: options?.envFileExists,
    tmdbConfigured,
    tmdbHint: tmdbConfigured
      ? 'TMDB_API_KEY is set — tv/movie items will call TMDB'
      : 'TMDB_API_KEY is missing — set it in .env (or Fly secrets) to track TV/movies',
  });

  let errorCount = 0;

  for (const item of items) {
    const t0 = Date.now();
    try {
      await ingestSourcesForTrackedItem({ userId, trackedItemId: item.id });

      let tmdbResult: Awaited<ReturnType<typeof ingestTmdbTrackedItem>> | undefined;

      if (item.type === 'band') {
        await ingestBandTrackedItem({ userId, trackedItemId: item.id });
      } else if (item.type === 'tv' || item.type === 'movie') {
        tmdbResult = await ingestTmdbTrackedItem({ userId, trackedItemId: item.id });
      } else if (item.type === 'book') {
        await ingestBookTrackedItem({ userId, trackedItemId: item.id });
      }

      log({
        msg: 'weekly_ingest_item_ok',
        trackedItemId: item.id,
        type: item.type,
        displayName: item.displayName,
        elapsedMs: Date.now() - t0,
        ...(tmdbResult ? { tmdb: tmdbResult } : {}),
      });

      await db.insert(jobRunItems).values({
        id: crypto.randomUUID(),
        jobRunId,
        trackedItemId: item.id,
        status: 'ok',
        elapsedMs: Date.now() - t0,
        error: null,
        createdAt: new Date(),
      });
    } catch (err) {
      errorCount += 1;
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        JSON.stringify(
          {
            msg: 'weekly_ingest_item_error',
            trackedItemId: item.id,
            type: item.type,
            displayName: item.displayName,
            elapsedMs: Date.now() - t0,
            error: message,
          },
          null,
          2,
        ),
      );

      await db.insert(jobRunItems).values({
        id: crypto.randomUUID(),
        jobRunId,
        trackedItemId: item.id,
        status: 'error',
        elapsedMs: Date.now() - t0,
        error: message,
        createdAt: new Date(),
      });
    }
  }

  await db
    .update(jobRuns)
    .set({
      finishedAt: new Date(),
      status: errorCount ? 'error' : 'ok',
      summaryJson: JSON.stringify({
        itemCount: items.length,
        errorCount,
      }),
    })
    .where(eq(jobRuns.id, jobRunId));

  const summary: WeeklyIngestSummary = {
    jobRunId,
    itemCount: items.length,
    errorCount,
    elapsedMs: Date.now() - startedAt,
    tmdbConfigured,
  };

  log({ msg: 'weekly_ingest_done', ...summary });
  return summary;
}
