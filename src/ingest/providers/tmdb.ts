import { and, eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { itemIdentities, trackedItems, userLocations } from '@/db/schema';

import { ingestLog } from '../log';
import type { IngestedEvent } from '../types';
import { normalizeText } from '../normalize';
import { upsertItemEvent } from '../upsertEvents';
import { resolveWatchRegion } from '../watchRegion';

function tmdbKey() {
  return process.env.TMDB_API_KEY ?? null;
}

export type TmdbIngestResult =
  | {
      ok: true;
      kind: 'tv' | 'movie';
      tmdbId: number;
      matchedLabel?: string;
      eventsWritten: number;
      status?: string;
      seasonCount?: number;
      crunchyroll?: CrunchyrollAvailability;
    }
  | {
      ok: false;
      reason:
        | 'no_api_key'
        | 'item_not_found'
        | 'wrong_type'
        | 'search_no_match'
        | 'invalid_identity'
        | 'details_fetch_failed';
      detail?: string;
    };

type TmdbSearchResponse<T> = { results?: T[] };

type TmdbTvSearchResult = { id: number; name: string; first_air_date?: string };
type TmdbMovieSearchResult = { id: number; title: string; release_date?: string };

type TmdbEpisodeSummary = {
  season_number: number;
  episode_number: number;
  air_date?: string | null;
  name?: string | null;
};

type TmdbTvDetails = {
  id: number;
  name: string;
  status?: string;
  seasons?: Array<{ season_number: number; air_date?: string | null; name?: string }>;
  homepage?: string | null;
  last_episode_to_air?: TmdbEpisodeSummary | null;
  next_episode_to_air?: TmdbEpisodeSummary | null;
};

type TmdbWatchProvider = { provider_id: number; provider_name: string };

type TmdbWatchProvidersResponse = {
  results?: Record<
    string,
    {
      link?: string;
      flatrate?: TmdbWatchProvider[];
      free?: TmdbWatchProvider[];
      ads?: TmdbWatchProvider[];
    }
  >;
};

export type CrunchyrollAvailability = {
  region: string;
  available: boolean;
  providerNames?: string[];
  error?: string;
};

type TmdbMovieDetails = {
  id: number;
  title: string;
  status?: string;
  release_date?: string | null;
  homepage?: string | null;
};

async function tmdbGet<T>(
  path: string,
  params: Record<string, string>,
  logContext: { trackedItemId: string; displayName: string },
): Promise<{ data: T | null; error?: string }> {
  const key = tmdbKey();
  if (!key) {
    return { data: null, error: 'no_api_key' };
  }

  const url = new URL(`https://api.themoviedb.org/3${path}`);
  url.searchParams.set('api_key', key);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res = await fetch(url.toString(), { redirect: 'follow' });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const detail = `HTTP ${res.status} ${path}${body ? `: ${body.slice(0, 200)}` : ''}`;
    ingestLog({
      msg: 'tmdb_request_failed',
      trackedItemId: logContext.trackedItemId,
      displayName: logContext.displayName,
      path,
      status: res.status,
      detail,
    });
    return { data: null, error: detail };
  }

  ingestLog({
    msg: 'tmdb_request_ok',
    trackedItemId: logContext.trackedItemId,
    displayName: logContext.displayName,
    path,
    status: res.status,
  });

  return { data: (await res.json()) as T };
}

async function resolveTmdbId(params: {
  type: 'tv' | 'movie';
  query: string;
  trackedItemId: string;
}) {
  const logContext = { trackedItemId: params.trackedItemId, displayName: params.query };

  if (params.type === 'tv') {
    const { data: json, error } = await tmdbGet<TmdbSearchResponse<TmdbTvSearchResult>>(
      '/search/tv',
      { query: params.query },
      logContext,
    );
    if (error) return { match: null, error };
    const top = json?.results?.[0];
    return top?.id ? { match: { id: top.id, label: top.name }, error: undefined } : { match: null, error: undefined };
  }

  const { data: json, error } = await tmdbGet<TmdbSearchResponse<TmdbMovieSearchResult>>(
    '/search/movie',
    { query: params.query },
    logContext,
  );
  if (error) return { match: null, error };
  const top = json?.results?.[0];
  return top?.id ? { match: { id: top.id, label: top.title }, error: undefined } : { match: null, error: undefined };
}

function parseDateOnly(dateOnly: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return null;
  return new Date(`${dateOnly}T00:00:00Z`);
}

function seasonEvent(displayName: string, s: { season_number: number; air_date?: string | null }) {
  const airDate = s.air_date ? parseDateOnly(s.air_date) : null;
  const now = new Date();

  if (!s.air_date) {
    return {
      eventType: 'season_announced',
      title: `${displayName} — Season ${s.season_number} announced (no date)`,
      summary: null,
      eventDate: null,
      canonicalKeyParts: { season: s.season_number, state: 'announced_no_date' },
    } satisfies IngestedEvent;
  }

  if (airDate && airDate.getTime() > now.getTime()) {
    return {
      eventType: 'season_release_date_set',
      title: `${displayName} — Season ${s.season_number} will release on ${s.air_date}`,
      summary: null,
      eventDate: airDate,
      canonicalKeyParts: { season: s.season_number, state: 'release_date_set', date: s.air_date },
    } satisfies IngestedEvent;
  }

  return {
    eventType: 'season_released',
    title: `${displayName} — Season ${s.season_number} released`,
    summary: s.air_date ? `Air date: ${s.air_date}` : null,
    eventDate: airDate,
    canonicalKeyParts: { season: s.season_number, state: 'released', date: s.air_date ?? null },
  } satisfies IngestedEvent;
}

function episodeEvent(displayName: string, ep: TmdbEpisodeSummary): IngestedEvent | null {
  const airDate = ep.air_date ? parseDateOnly(ep.air_date) : null;
  if (!airDate) return null;

  const code = `S${ep.season_number}E${ep.episode_number}`;
  const summary = ep.name?.trim() ? `“${ep.name.trim()}”` : null;

  if (airDate.getTime() > Date.now()) {
    return {
      eventType: 'episode_air_date_set',
      title: `${displayName} — ${code} airs on ${ep.air_date}`,
      summary,
      eventDate: airDate,
      canonicalKeyParts: {
        season: ep.season_number,
        episode: ep.episode_number,
        state: 'air_date_set',
        date: ep.air_date,
      },
    };
  }

  return {
    eventType: 'episode_aired',
    title: `${displayName} — ${code} aired`,
    summary: summary ? `${summary} · Air date: ${ep.air_date}` : `Air date: ${ep.air_date}`,
    eventDate: airDate,
    canonicalKeyParts: { season: ep.season_number, episode: ep.episode_number, state: 'aired' },
  };
}

async function getUserCountry(userId: string) {
  const rows = await db
    .select({ country: userLocations.country })
    .from(userLocations)
    .where(eq(userLocations.userId, userId))
    .limit(1);
  return rows[0]?.country ?? null;
}

/**
 * TMDB's watch-provider data (sourced from JustWatch) is the only stable way to
 * know whether a title streams on Crunchyroll; Crunchyroll has no public API.
 */
async function ingestCrunchyrollAvailability(params: {
  userId: string;
  trackedItemId: string;
  displayName: string;
  kind: 'tv' | 'movie';
  tmdbId: number;
}): Promise<{ availability: CrunchyrollAvailability; eventsWritten: number }> {
  const region = resolveWatchRegion(await getUserCountry(params.userId));
  const { data, error } = await tmdbGet<TmdbWatchProvidersResponse>(
    `/${params.kind}/${params.tmdbId}/watch/providers`,
    {},
    { trackedItemId: params.trackedItemId, displayName: params.displayName },
  );

  if (!data) {
    return { availability: { region, available: false, error }, eventsWritten: 0 };
  }

  const entry = data.results?.[region];
  const offers = [...(entry?.flatrate ?? []), ...(entry?.free ?? []), ...(entry?.ads ?? [])];
  const providerNames = [
    ...new Set(
      offers.filter((p) => /crunchyroll/i.test(p.provider_name)).map((p) => p.provider_name),
    ),
  ];

  if (!providerNames.length) {
    return { availability: { region, available: false }, eventsWritten: 0 };
  }

  await upsertItemEvent({
    trackedItemId: params.trackedItemId,
    provider: 'tmdb',
    event: {
      eventType: 'streaming_available',
      title: `${params.displayName} — Streaming on Crunchyroll (${region})`,
      summary: providerNames.length > 1 || providerNames[0] !== 'Crunchyroll'
        ? `Via ${providerNames.join(', ')}`
        : null,
      eventDate: null,
      sourceEntityId: `${params.tmdbId}:watch:${region}:crunchyroll`,
      // sourceUrl feeds the canonical hash, so build it ourselves rather than trusting entry.link to stay stable.
      sourceUrl: `https://www.themoviedb.org/${params.kind}/${params.tmdbId}/watch?locale=${region}`,
      rawKey: `tmdb:${params.kind}:${params.tmdbId}:watch:${region}:crunchyroll`,
      canonicalKeyParts: { provider: 'crunchyroll', region },
    },
  });

  return { availability: { region, available: true, providerNames }, eventsWritten: 1 };
}

export async function ingestTmdbTrackedItem(params: {
  userId: string;
  trackedItemId: string;
}): Promise<TmdbIngestResult> {
  if (!tmdbKey()) {
    ingestLog({
      msg: 'tmdb_skipped',
      trackedItemId: params.trackedItemId,
      reason: 'no_api_key',
      hint: 'Set TMDB_API_KEY in .env (use the v3 API key, not the read access token)',
    });
    return { ok: false, reason: 'no_api_key' };
  }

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

  if (!item.length) {
    return { ok: false, reason: 'item_not_found' };
  }

  const it = item[0]!;
  if (it.type !== 'tv' && it.type !== 'movie') {
    return { ok: false, reason: 'wrong_type', detail: it.type };
  }

  ingestLog({
    msg: 'tmdb_ingest_start',
    trackedItemId: it.id,
    displayName: it.displayName,
    type: it.type,
  });

  const identity = await db
    .select({ providerEntityId: itemIdentities.providerEntityId })
    .from(itemIdentities)
    .where(and(eq(itemIdentities.trackedItemId, it.id), eq(itemIdentities.provider, 'tmdb')))
    .limit(1);

  let providerEntityId: string | null = identity[0]?.providerEntityId ?? null;
  let matchedLabel: string | undefined;

  if (!providerEntityId) {
    const { match: resolved, error } = await resolveTmdbId({
      type: it.type as 'tv' | 'movie',
      query: it.displayName,
      trackedItemId: it.id,
    });

    if (error === 'no_api_key') {
      return { ok: false, reason: 'no_api_key' };
    }

    if (!resolved) {
      ingestLog({
        msg: 'tmdb_search_no_match',
        trackedItemId: it.id,
        displayName: it.displayName,
        type: it.type,
        detail: error,
      });
      return {
        ok: false,
        reason: error ? 'details_fetch_failed' : 'search_no_match',
        detail: error,
      };
    }

    matchedLabel = resolved.label;
    providerEntityId = `${it.type}:${resolved.id}`;

    ingestLog({
      msg: 'tmdb_search_match',
      trackedItemId: it.id,
      displayName: it.displayName,
      type: it.type,
      tmdbId: resolved.id,
      matchedLabel: resolved.label,
    });

    await db
      .insert(itemIdentities)
      .values({
        id: crypto.randomUUID(),
        trackedItemId: it.id,
        provider: 'tmdb',
        providerEntityId,
        normalizedName: normalizeText(it.displayName),
        metadataJson: JSON.stringify({ label: resolved.label }),
      })
      .onConflictDoNothing();
  } else {
    ingestLog({
      msg: 'tmdb_using_cached_identity',
      trackedItemId: it.id,
      displayName: it.displayName,
      providerEntityId,
    });
  }

  const [kind, idStr] = providerEntityId.split(':');
  const id = Number(idStr);
  if (!id || (kind !== 'tv' && kind !== 'movie')) {
    return { ok: false, reason: 'invalid_identity', detail: providerEntityId };
  }

  const logContext = { trackedItemId: it.id, displayName: it.displayName };
  let eventsWritten = 0;

  if (kind === 'tv') {
    const { data: details, error } = await tmdbGet<TmdbTvDetails>(`/tv/${id}`, {}, logContext);
    if (error === 'no_api_key') return { ok: false, reason: 'no_api_key' };
    if (!details) {
      return { ok: false, reason: 'details_fetch_failed', detail: error };
    }

    const status = (details.status ?? '').trim() || 'Unknown';
    await upsertItemEvent({
      trackedItemId: it.id,
      provider: 'tmdb',
      event: {
        eventType: 'show_status',
        title: `${it.displayName} — Status: ${status}`,
        summary: null,
        // Must stay null: eventDate feeds the canonical hash, so "now" would add a duplicate every run.
        eventDate: null,
        sourceEntityId: String(details.id),
        sourceUrl: details.homepage ?? `https://www.themoviedb.org/tv/${details.id}`,
        rawKey: `tmdb:tv:${details.id}:status:${status}`,
        canonicalKeyParts: { status: normalizeText(status) },
      },
    });
    eventsWritten += 1;

    const seasons = (details.seasons ?? []).filter((s) => s.season_number !== 0);
    for (const s of seasons) {
      const ev = seasonEvent(it.displayName, s);
      await upsertItemEvent({
        trackedItemId: it.id,
        provider: 'tmdb',
        event: {
          ...ev,
          sourceEntityId: `${details.id}:season:${s.season_number}`,
          sourceUrl: details.homepage ?? `https://www.themoviedb.org/tv/${details.id}`,
          rawKey: `tmdb:tv:${details.id}:season:${s.season_number}:${s.air_date ?? 'no-date'}`,
        },
      });
      eventsWritten += 1;
    }

    const episodes = [details.last_episode_to_air, details.next_episode_to_air].filter(
      (ep): ep is TmdbEpisodeSummary => Boolean(ep),
    );
    for (const ep of episodes) {
      const ev = episodeEvent(it.displayName, ep);
      if (!ev) continue;
      await upsertItemEvent({
        trackedItemId: it.id,
        provider: 'tmdb',
        event: {
          ...ev,
          sourceEntityId: `${details.id}:season:${ep.season_number}:episode:${ep.episode_number}`,
          sourceUrl: `https://www.themoviedb.org/tv/${details.id}/season/${ep.season_number}/episode/${ep.episode_number}`,
          rawKey: `tmdb:tv:${details.id}:s${ep.season_number}e${ep.episode_number}:${ep.air_date}`,
        },
      });
      eventsWritten += 1;
    }

    const crunchyroll = await ingestCrunchyrollAvailability({
      userId: params.userId,
      trackedItemId: it.id,
      displayName: it.displayName,
      kind: 'tv',
      tmdbId: id,
    });
    eventsWritten += crunchyroll.eventsWritten;

    const result = {
      ok: true as const,
      kind: 'tv' as const,
      tmdbId: id,
      matchedLabel,
      eventsWritten,
      status,
      seasonCount: seasons.length,
      crunchyroll: crunchyroll.availability,
    };

    ingestLog({ msg: 'tmdb_ingest_ok', trackedItemId: it.id, displayName: it.displayName, ...result });
    return result;
  }

  const { data: details, error } = await tmdbGet<TmdbMovieDetails>(`/movie/${id}`, {}, logContext);
  if (error === 'no_api_key') return { ok: false, reason: 'no_api_key' };
  if (!details) {
    return { ok: false, reason: 'details_fetch_failed', detail: error };
  }

  const date = details.release_date ? parseDateOnly(details.release_date) : null;
  const now = new Date();
  const upcoming = date ? date.getTime() > now.getTime() : false;
  const status = (details.status ?? '').trim() || 'Unknown';

  const ev: IngestedEvent = {
    eventType: upcoming ? 'movie_upcoming' : 'movie_released',
    title: `${it.displayName} — ${upcoming ? 'Releases' : 'Released'}${details.release_date ? ` (${details.release_date})` : ''}`,
    summary: `TMDB status: ${status}`,
    eventDate: date,
    sourceEntityId: String(details.id),
    sourceUrl: details.homepage ?? `https://www.themoviedb.org/movie/${details.id}`,
    rawKey: `tmdb:movie:${details.id}:${details.release_date ?? 'no-date'}:${status}`,
    canonicalKeyParts: {
      releaseDate: details.release_date ?? null,
      status: normalizeText(status),
      bucket: upcoming ? 'upcoming' : 'released',
    },
  };

  await upsertItemEvent({ trackedItemId: it.id, provider: 'tmdb', event: ev });
  eventsWritten += 1;

  const crunchyroll = await ingestCrunchyrollAvailability({
    userId: params.userId,
    trackedItemId: it.id,
    displayName: it.displayName,
    kind: 'movie',
    tmdbId: id,
  });
  eventsWritten += crunchyroll.eventsWritten;

  const result = {
    ok: true as const,
    kind: 'movie' as const,
    tmdbId: id,
    matchedLabel,
    eventsWritten,
    status,
    crunchyroll: crunchyroll.availability,
  };

  ingestLog({ msg: 'tmdb_ingest_ok', trackedItemId: it.id, displayName: it.displayName, ...result });
  return result;
}
