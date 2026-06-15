import Parser from 'rss-parser';

import { normalizeText, normalizeUrl } from '../normalize';
import type { IngestedEvent } from '../types';

const parser = new Parser();

export async function ingestRss(url: string): Promise<IngestedEvent[]> {
  const feed = await parser.parseURL(url);

  return (feed.items ?? []).slice(0, 50).map((item) => {
    const title = item.title?.trim() || 'Update posted';
    const link = item.link ? normalizeUrl(item.link) : null;
    const pubDate = item.isoDate ? new Date(item.isoDate) : null;

    return {
      eventType: 'source_posted',
      title,
      summary: (item.contentSnippet || item.content || item.summary || '').trim() || null,
      eventDate: pubDate,
      sourceEntityId: item.guid?.trim() || link,
      sourceUrl: link,
      rawKey: item.guid?.trim() || link || normalizeText(title),
      canonicalKeyParts: {
        title: normalizeText(title),
        link,
        pubDate: pubDate ? pubDate.toISOString() : null,
      },
    };
  });
}

