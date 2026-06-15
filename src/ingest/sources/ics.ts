import * as ical from 'node-ical';

import { normalizeText, normalizeUrl } from '../normalize';
import type { IngestedEvent } from '../types';

export async function ingestIcs(url: string): Promise<IngestedEvent[]> {
  const data = await ical.async.fromURL(url);

  const events: IngestedEvent[] = [];
  for (const entry of Object.values(data)) {
    if (!entry || entry.type !== 'VEVENT') continue;

    const title = String(entry.summary ?? 'Calendar event').trim();
    const start = entry.start instanceof Date ? entry.start : null;
    const location = entry.location ? String(entry.location).trim() : null;
    const description = entry.description ? String(entry.description).trim() : null;
    const sourceUrl = entry.url ? normalizeUrl(String(entry.url)) : normalizeUrl(url);

    events.push({
      eventType: 'calendar_event',
      title: location ? `${title} — ${location}` : title,
      summary: description,
      eventDate: start,
      sourceEntityId: entry.uid ? String(entry.uid) : null,
      sourceUrl,
      rawKey: entry.uid ? String(entry.uid) : normalizeText(`${title}|${start?.toISOString() ?? ''}`),
      canonicalKeyParts: {
        title: normalizeText(title),
        start: start ? start.toISOString() : null,
        location: location ? normalizeText(location) : null,
        sourceUrl,
      },
    });
  }

  // Limit to reduce noise/cost.
  return events.sort((a, b) => (b.eventDate?.getTime() ?? 0) - (a.eventDate?.getTime() ?? 0)).slice(0, 200);
}

