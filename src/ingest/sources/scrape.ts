import * as cheerio from 'cheerio';

import { sha256Hex } from '../hash';
import { normalizeText, normalizeUrl } from '../normalize';
import type { IngestedEvent } from '../types';

export type HtmlFragmentScrapeConfig = {
  selector?: string;
  lastContentHash?: string;
};

const DEFAULT_SELECTOR = 'main, body';

export async function scrapeHtmlFragment(
  url: string,
  config: HtmlFragmentScrapeConfig,
): Promise<{ events: IngestedEvent[]; nextConfig: HtmlFragmentScrapeConfig }> {
  const res = await fetch(url, {
    headers: {
      'user-agent':
        'media-update-tracker/0.1 (+https://example.invalid; personal project)',
    },
    redirect: 'follow',
  });

  if (!res.ok) {
    return { events: [], nextConfig: config };
  }

  const html = await res.text();
  const $ = cheerio.load(html);

  const selector = config.selector?.trim() || DEFAULT_SELECTOR;
  const text = $(selector).text().replace(/\s+/g, ' ').trim();
  const contentHash = sha256Hex(text);

  const nextConfig: HtmlFragmentScrapeConfig = {
    selector,
    lastContentHash: contentHash,
  };

  if (!config.lastContentHash) {
    // First run: store baseline, no event.
    return { events: [], nextConfig };
  }

  if (config.lastContentHash === contentHash) {
    return { events: [], nextConfig };
  }

  const normalizedUrl = normalizeUrl(url);
  const title =
    $('meta[property="og:title"]').attr('content')?.trim() ||
    $('title').text().trim() ||
    'Page changed';

  const summary =
    $('meta[property="og:description"]').attr('content')?.trim() ||
    null;

  const event: IngestedEvent = {
    eventType: 'page_changed',
    title,
    summary,
    eventDate: new Date(),
    sourceUrl: normalizedUrl,
    rawKey: contentHash,
    canonicalKeyParts: {
      url: normalizedUrl,
      selector: normalizeText(selector),
      contentHash,
    },
  };

  return { events: [event], nextConfig };
}

