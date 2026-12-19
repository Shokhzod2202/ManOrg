import { own } from './base';

/**
 * Decided 2026-12-16 (owner): every place on the Haydar halal shops map shows on HayPay's map too,
 * as data only (public/halal-places.json, made by scripts/import-halal-places.mjs).
 */
export type PlaceKind = 'shop' | 'restaurant' | 'cis' | 'mosque';

export interface HalalPlace {
  id: string;
  kind: PlaceKind;
  name: string;
  lat: number;
  lng: number;
  address?: string;
  phone?: string;
  hours?: string;
  /** Russian/Uzbek shops: what kind of shop. */
  about?: string;
  /** The place's own page in Naver Map / KakaoMap. */
  naver?: string;
  kakao?: string;
  instagram?: string;
  telegram?: string;
  menu?: string;
  /** Decided 2026-12-18 (owner): the place's own website (mosques). */
  website?: string;
}

export interface HalalPlaces {
  source: string;
  updated: string | null;
  places: HalalPlace[];
}

/** The kinds with a show/hide chip. Mosques show only from Near me (decided 2026-12-17). */
export const PLACE_KINDS: PlaceKind[] = ['shop', 'restaurant', 'cis'];

let cached: Promise<HalalPlaces> | null = null;

/** Loaded once per visit; an empty list when it cannot load (the HayPay stores still show). */
export function loadHalalPlaces(): Promise<HalalPlaces> {
  cached ??= fetch(own('/halal-places.json'))
    .then((r) => (r.ok ? (r.json() as Promise<HalalPlaces>) : Promise.reject(new Error('places'))))
    .catch(() => {
      cached = null;
      return { source: '', updated: null, places: [] };
    });
  return cached;
}

let mosques: Promise<HalalPlace[]> | null = null;

/**
 * Decided 2026-12-17 (owner): mosques, shown from Near me → Mosques. The owner sends the list later;
 * until then public/mosques.json is empty and Near me says the list is coming.
 */
export function loadMosques(): Promise<HalalPlace[]> {
  mosques ??= fetch(own('/mosques.json'))
    .then((r) => (r.ok ? (r.json() as Promise<HalalPlaces>) : Promise.reject(new Error('mosques'))))
    .then((d) => d.places.map((p) => ({ ...p, kind: 'mosque' as const })))
    .catch(() => {
      mosques = null;
      return [];
    });
  return mosques;
}

/** Metres between two points (good enough at shop distances). */
export function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = 6_371_000;
  const toRad = Math.PI / 180;
  const x = (bLng - aLng) * toRad * Math.cos(((aLat + bLat) / 2) * toRad);
  const y = (bLat - aLat) * toRad;
  return Math.sqrt(x * x + y * y) * r;
}

/** A place already on HayPay (a store within 40 m) shows once, as the HayPay store. */
export const SAME_PLACE_M = 40;

/**
 * The same shop under the same name a little further away (a store's saved place and the map's
 * may differ by a building or two) also shows once (decided 2026-12-17).
 */
export const SAME_NAME_M = 500;

const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function withoutHayPayStores(
  places: HalalPlace[],
  stores: { name?: string; latitude?: number | null; longitude?: number | null }[],
): HalalPlace[] {
  const located = stores.filter(
    (s): s is { name?: string; latitude: number; longitude: number } =>
      typeof s.latitude === 'number' && typeof s.longitude === 'number',
  );
  return places.filter(
    (p) =>
      !located.some((s) => {
        const m = metres(p.lat, p.lng, s.latitude, s.longitude);
        return m < SAME_PLACE_M || (m < SAME_NAME_M && !!s.name && plain(s.name) === plain(p.name));
      }),
  );
}

/** The first phone number, for a tel: link ("02-6404-7774, 010-…" → "02-6404-7774"). */
export function firstPhone(phone: string | undefined): string | null {
  const m = phone?.match(/\+?\d[\d\s-]{6,}\d/);
  return m ? m[0].replace(/[\s-]/g, '') : null;
}

/**
 * Decided 2026-12-17 (owner): Near me shows this many of the closest places of each kind. Since
 * 2026-12-19 stores are not counted: every store within NEAR_STORES_M shows instead.
 */
export const NEAR_COUNT = { mosques: 25 } as const;

/** Decided 2026-12-19 (owner): Near me → Stores lists every store within 5 km, closest first. */
export const NEAR_STORES_M = 5000;

/** Decided 2026-12-19 (owner): Near me → Restaurants lists every restaurant within 20 km. */
export const NEAR_RESTAURANTS_M = 20_000;

/** Every point within `radius` metres of `from`, closest first, each with its distance. */
export function within<T extends { lat: number; lng: number }>(
  from: { lat: number; lng: number },
  points: T[],
  radius: number,
): (T & { metres: number })[] {
  return nearest(from, points, points.length).filter((p) => p.metres <= radius);
}

/** The `count` closest points to `from`, closest first, each with its distance in metres. */
export function nearest<T extends { lat: number; lng: number }>(
  from: { lat: number; lng: number },
  points: T[],
  count: number,
): (T & { metres: number })[] {
  return points
    .map((p) => ({ ...p, metres: metres(from.lat, from.lng, p.lat, p.lng) }))
    .sort((a, b) => a.metres - b.metres)
    .slice(0, count);
}

/** "350 m", "1.2 km", "15 km". */
export function distanceLabel(m: number): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return m < 10_000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`;
}

/**
 * Decided 2026-12-19 (owner): a place's pin is the first letter of its name in a circle. Brackets,
 * numbers and marks before the name are skipped; a name with no letter shows a dot.
 */
export function initial(name: string): string {
  const m = /\p{L}/u.exec(name);
  return m ? m[0].toLocaleUpperCase() : '•';
}

/**
 * Decided 2026-12-19 (owner): the map shows a chosen place or the person from about 50 m up. At
 * zoom 17 one screen of a phone is about 250 m across in Korea, so a 50 m scale bar.
 */
export const CLOSE_ZOOM = 17;

/** A name as typed or shown, for matching: lower case, no accents, apostrophes or extra spaces. */
export function nameKey(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[’'‘`ʻʼ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Decided 2026-12-19 (owner): search shows at most this many places. */
export const SEARCH_LIMIT = 30;

/**
 * Decided 2026-12-19 (owner): places whose name contains what was typed. Names that start with it
 * come first; then the closest (when the person's place is known), else A to Z. Distance is NaN
 * when the place is not known.
 */
export function searchPlaces<T extends { name: string; lat: number; lng: number }>(
  query: string,
  points: T[],
  from: { lat: number; lng: number } | null,
  limit = SEARCH_LIMIT,
): (T & { metres: number })[] {
  const q = nameKey(query);
  if (!q) return [];
  return points
    .map((p) => ({ p, key: nameKey(p.name) }))
    .filter(({ key }) => key.includes(q))
    .map(({ p, key }) => ({
      ...p,
      metres: from ? metres(from.lat, from.lng, p.lat, p.lng) : Number.NaN,
      starts: key.startsWith(q) || key.includes(` ${q}`),
    }))
    .sort((a, b) =>
      a.starts !== b.starts
        ? a.starts
          ? -1
          : 1
        : from
          ? a.metres - b.metres
          : a.name.localeCompare(b.name),
    )
    .slice(0, limit)
    .map(({ starts: _starts, ...p }) => p as T & { metres: number });
}
