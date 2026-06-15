import { and, eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { itemSources, trackedItems } from '@/db/schema';

import { ingestIcs } from './sources/ics';
import { ingestRss } from './sources/rss';
import { scrapeHtmlFragment, type HtmlFragmentScrapeConfig } from './sources/scrape';
import { upsertItemEvent } from './upsertEvents';

function safeJsonParse<T>(input: string | null | undefined): T | null {
  if (!input) return null;
  try {
    return JSON.parse(input) as T;
  } catch {
    return null;
  }
}

export async function ingestSourcesForTrackedItem(params: {
  userId: string;
  trackedItemId: string;
}) {
  const sources = await db
    .select({
      id: itemSources.id,
      kind: itemSources.kind,
      provider: itemSources.provider,
      url: itemSources.url,
      enabled: itemSources.enabled,
      configJson: itemSources.configJson,
    })
    .from(itemSources)
    .innerJoin(trackedItems, eq(itemSources.trackedItemId, trackedItems.id))
    .where(and(eq(trackedItems.userId, params.userId), eq(trackedItems.id, params.trackedItemId)));

  for (const src of sources) {
    if (!src.enabled) continue;

    if (src.kind === 'rss') {
      const events = await ingestRss(src.url);
      for (const e of events) {
        await upsertItemEvent({
          trackedItemId: params.trackedItemId,
          sourceId: src.id,
          provider: src.provider ?? 'rss',
          event: e,
        });
      }
      continue;
    }

    if (src.kind === 'ics') {
      const events = await ingestIcs(src.url);
      for (const e of events) {
        await upsertItemEvent({
          trackedItemId: params.trackedItemId,
          sourceId: src.id,
          provider: src.provider ?? 'ics',
          event: e,
        });
      }
      continue;
    }

    if (src.kind === 'scrape') {
      const config = safeJsonParse<HtmlFragmentScrapeConfig>(src.configJson) ?? {};
      const { events, nextConfig } = await scrapeHtmlFragment(src.url, config);

      // Store the new baseline hash (or latest hash after change).
      await db
        .update(itemSources)
        .set({ configJson: JSON.stringify(nextConfig) })
        .where(eq(itemSources.id, src.id));

      for (const e of events) {
        await upsertItemEvent({
          trackedItemId: params.trackedItemId,
          sourceId: src.id,
          provider: src.provider ?? 'scrape',
          event: e,
        });
      }
      continue;
    }
  }
}

