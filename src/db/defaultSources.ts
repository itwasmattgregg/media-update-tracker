/** Built-in API sources attached when an item is created (and backfilled for older items). */
export type DefaultSource = {
  kind: 'api';
  provider: string;
  url: string;
};

export function defaultApiSourcesForType(type: string): DefaultSource[] {
  switch (type) {
    case 'tv':
      return [{ kind: 'api', provider: 'tmdb', url: 'tmdb://tv' }];
    case 'movie':
      return [{ kind: 'api', provider: 'tmdb', url: 'tmdb://movie' }];
    case 'band':
      return [
        { kind: 'api', provider: 'bandsintown', url: 'bandsintown://events' },
        { kind: 'api', provider: 'musicbrainz', url: 'musicbrainz://release-groups' },
      ];
    case 'book':
      return [{ kind: 'api', provider: 'googlebooks', url: 'googlebooks://volumes' }];
    default:
      return [];
  }
}
