import { own } from './base';

/**
 * Decided 2026-12-16 (owner): every place on the Haydar halal shops map shows on HayPay's map too,
 * as data only (public/halal-places.json, made by scripts/import-halal-places.mjs).
 */
export type PlaceKind = 'shop' | 'restaurant' | 'cis';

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
}

export interface HalalPlaces {
  source: string;
  updated: string | null;
  places: HalalPlace[];
}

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

export function withoutHayPayStores(
  places: HalalPlace[],
  stores: { latitude?: number | null; longitude?: number | null }[],
): HalalPlace[] {
  const located = stores.filter(
    (s): s is { latitude: number; longitude: number } =>
      typeof s.latitude === 'number' && typeof s.longitude === 'number',
  );
  return places.filter(
    (p) => !located.some((s) => metres(p.lat, p.lng, s.latitude, s.longitude) < SAME_PLACE_M),
  );
}

/** The first phone number, for a tel: link ("02-6404-7774, 010-…" → "02-6404-7774"). */
export function firstPhone(phone: string | undefined): string | null {
  const m = phone?.match(/\+?\d[\d\s-]{6,}\d/);
  return m ? m[0].replace(/[\s-]/g, '') : null;
}
