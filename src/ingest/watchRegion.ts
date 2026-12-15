import { normalizeText } from './normalize';

const ALIASES: Record<string, string> = {
  usa: 'US',
  'u.s.': 'US',
  'u.s.a.': 'US',
  america: 'US',
  'united states of america': 'US',
  uk: 'GB',
  'u.k.': 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'great britain': 'GB',
  korea: 'KR',
};

let nameToCode: Map<string, string> | null = null;

function regionNames() {
  if (nameToCode) return nameToCode;
  nameToCode = new Map();
  const display = new Intl.DisplayNames(['en'], { type: 'region' });
  const A = 'A'.charCodeAt(0);
  for (let i = 0; i < 26; i++) {
    for (let j = 0; j < 26; j++) {
      const code = String.fromCharCode(A + i, A + j);
      const name = display.of(code);
      // Unknown codes echo back unchanged; deprecated ones (DD, UK, …)
      // canonicalize to their replacement and share its display name.
      if (!name || name === code) continue;
      if (Intl.getCanonicalLocales(`und-${code}`)[0] !== `und-${code}`) continue;
      nameToCode.set(normalizeText(name), code);
    }
  }
  return nameToCode;
}

/**
 * Map a free-text country (as typed into the location form) to the ISO 3166-1
 * alpha-2 code TMDB uses for watch-provider regions.
 */
export function countryToRegionCode(country: string | null | undefined): string | null {
  if (!country) return null;
  const trimmed = country.trim();
  if (/^[a-z]{2}$/i.test(trimmed)) return trimmed.toUpperCase();
  const key = normalizeText(trimmed);
  return ALIASES[key] ?? regionNames().get(key) ?? null;
}

export function resolveWatchRegion(country: string | null | undefined) {
  const override = process.env.WATCH_REGION?.trim();
  if (override) return override.toUpperCase();
  return countryToRegionCode(country) ?? 'US';
}
