import { and, eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { itemIdentities, trackedItems, userLocations } from '@/db/schema';

import type { IngestedEvent } from '../types';
import { normalizeText } from '../normalize';
import { upsertItemEvent } from '../upsertEvents';

type BandsintownEvent = {
  id: string;
  datetime: string;
  url?: string;
  venue: {
    name: string;
    city: string;
    region?: string;
    country: string;
  };
};

async function fetchBandsintownEvents(artistName: string) {
  const appId = process.env.BANDSINTOWN_APP_ID ?? 'media-update-tracker';
  const url = `https://rest.bandsintown.com/artists/${encodeURIComponent(
    artistName,
  )}/events?app_id=${encodeURIComponent(appId)}`;

  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) return [];
  const json = (await res.json()) as unknown;
  if (!Array.isArray(json)) return [];
  return json as BandsintownEvent[];
}

type MusicBrainzArtistSearchResponse = {
  artists?: Array<{ id: string; name: string; score?: number }>;
};

type MusicBrainzReleaseGroupResponse = {
  'release-groups'?: Array<{
    id: string;
    title: string;
    'first-release-date'?: string;
    'primary-type'?: string;
  }>;
};

async function fetchMusicBrainzArtistIdByName(name: string) {
  const query = `artist:${JSON.stringify(name)}`;
  const url = `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(
    query,
  )}&fmt=json&limit=5`;

  const res = await fetch(url, {
    headers: {
      'user-agent':
        process.env.MUSICBRAINZ_USER_AGENT ??
        'media-update-tracker/0.1 (personal project)',
    },
  });
  if (!res.ok) return null;

  const json = (await res.json()) as MusicBrainzArtistSearchResponse;
  const top = json.artists?.[0];
  if (!top?.id) return null;
  return top.id;
}

async function fetchMusicBrainzAlbumReleaseGroups(artistId: string) {
  const url = `https://musicbrainz.org/ws/2/release-group?artist=${encodeURIComponent(
    artistId,
  )}&type=album&fmt=json&limit=100`;

  const res = await fetch(url, {
    headers: {
      'user-agent':
        process.env.MUSICBRAINZ_USER_AGENT ??
        'media-update-tracker/0.1 (personal project)',
    },
  });
  if (!res.ok) return [];
  const json = (await res.json()) as MusicBrainzReleaseGroupResponse;
  return json['release-groups'] ?? [];
}

function parseDateOnly(dateOnly: string) {
  // MusicBrainz often returns YYYY or YYYY-MM or YYYY-MM-DD.
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return new Date(`${dateOnly}T00:00:00Z`);
  if (/^\d{4}-\d{2}$/.test(dateOnly)) return new Date(`${dateOnly}-01T00:00:00Z`);
  if (/^\d{4}$/.test(dateOnly)) return new Date(`${dateOnly}-01-01T00:00:00Z`);
  return null;
}

function cityMatches(params: {
  venueCity: string;
  venueRegion?: string;
  venueCountry: string;
  userCity: string;
  userRegion?: string | null;
  userCountry: string;
}) {
  if (normalizeText(params.venueCountry) !== normalizeText(params.userCountry)) return false;
  if (normalizeText(params.venueCity) !== normalizeText(params.userCity)) return false;
  if (params.userRegion) {
    const v = params.venueRegion ? normalizeText(params.venueRegion) : '';
    const u = normalizeText(params.userRegion);
    if (v && v !== u) return false;
  }
  return true;
}

export async function ingestBandTrackedItem(params: {
  userId: string;
  trackedItemId: string;
}) {
  const item = await db
    .select({
      id: trackedItems.id,
      displayName: trackedItems.displayName,
    })
    .from(trackedItems)
    .where(and(eq(trackedItems.id, params.trackedItemId), eq(trackedItems.userId, params.userId)))
    .limit(1);

  if (!item.length) return;
  const displayName = item[0]!.displayName;

  const location = await db
    .select({
      city: userLocations.city,
      region: userLocations.region,
      country: userLocations.country,
    })
    .from(userLocations)
    .where(eq(userLocations.userId, params.userId))
    .limit(1);

  // 1) Concerts (Bandsintown)
  if (location.length) {
    const loc = location[0]!;
    const upcoming = await fetchBandsintownEvents(displayName);
    const relevant = upcoming.filter((e) =>
      cityMatches({
        venueCity: e.venue.city,
        venueRegion: e.venue.region,
        venueCountry: e.venue.country,
        userCity: loc.city,
        userRegion: loc.region,
        userCountry: loc.country,
      }),
    );

    for (const e of relevant) {
      const when = new Date(e.datetime);
      const venue = `${e.venue.name}, ${e.venue.city}`;
      const ev: IngestedEvent = {
        eventType: 'concert',
        title: `${displayName} — ${venue}`,
        summary: 'Upcoming show in your saved city.',
        eventDate: when,
        sourceEntityId: e.id,
        sourceUrl: e.url ?? null,
        rawKey: `bandsintown:${e.id}`,
        canonicalKeyParts: {
          venueCity: normalizeText(e.venue.city),
          venueName: normalizeText(e.venue.name),
          datetime: when.toISOString(),
        },
      };

      await upsertItemEvent({
        trackedItemId: params.trackedItemId,
        sourceId: null,
        provider: 'bandsintown',
        event: ev,
      });
    }
  }

  // 2) Albums (MusicBrainz)
  const existingMb = await db
    .select({ providerEntityId: itemIdentities.providerEntityId })
    .from(itemIdentities)
    .where(
      and(
        eq(itemIdentities.trackedItemId, params.trackedItemId),
        eq(itemIdentities.provider, 'musicbrainz'),
      ),
    )
    .limit(1);

  let mbArtistId: string | null = existingMb[0]?.providerEntityId ?? null;
  if (!mbArtistId) {
    mbArtistId = await fetchMusicBrainzArtistIdByName(displayName);
    if (mbArtistId) {
      await db
        .insert(itemIdentities)
        .values({
          id: crypto.randomUUID(),
          trackedItemId: params.trackedItemId,
          provider: 'musicbrainz',
          providerEntityId: mbArtistId,
          normalizedName: normalizeText(displayName),
          metadataJson: null,
        })
        .onConflictDoNothing();
    }
  }

  if (mbArtistId) {
    const groups = await fetchMusicBrainzAlbumReleaseGroups(mbArtistId);
    const today = new Date();

    for (const g of groups) {
      if (!g.title) continue;
      const dateOnly = g['first-release-date'];
      const date = dateOnly ? parseDateOnly(dateOnly) : null;
      const isUpcoming = date ? date.getTime() > today.getTime() : false;

      const ev: IngestedEvent = {
        eventType: isUpcoming ? 'album_upcoming' : 'album_released',
        title: `${displayName} — ${g.title}`,
        summary: dateOnly
          ? isUpcoming
            ? `Album scheduled for ${dateOnly}.`
            : `Album released (${dateOnly}).`
          : 'Album listed (no release date).',
        eventDate: date,
        sourceEntityId: g.id,
        sourceUrl: `https://musicbrainz.org/release-group/${g.id}`,
        rawKey: `musicbrainz:${g.id}`,
        canonicalKeyParts: {
          releaseGroupId: g.id,
          firstReleaseDate: dateOnly ?? null,
          bucket: isUpcoming ? 'upcoming' : 'released',
        },
      };

      await upsertItemEvent({
        trackedItemId: params.trackedItemId,
        sourceId: null,
        provider: 'musicbrainz',
        event: ev,
      });
    }
  }
}

