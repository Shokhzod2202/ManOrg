import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { firstPhone, type HalalPlaces, metres, withoutHayPayStores } from './halal-places';

const data = JSON.parse(
  readFileSync(join(__dirname, '../../public/halal-places.json'), 'utf8'),
) as HalalPlaces;

describe('halal shops map places on HayPay (decided 2026-12-16)', () => {
  it('holds every shop, restaurant and Russian/Uzbek shop, inside Korea, with unique ids', () => {
    expect(data.places.length).toBeGreaterThanOrEqual(500);
    for (const kind of ['shop', 'restaurant', 'cis'])
      expect(data.places.some((p) => p.kind === kind)).toBe(true);
    for (const p of data.places) {
      expect(p.lat).toBeGreaterThan(33);
      expect(p.lat).toBeLessThan(39);
      expect(p.lng).toBeGreaterThan(124);
      expect(p.lng).toBeLessThan(132);
      expect(p.name.length).toBeGreaterThan(0);
    }
    expect(new Set(data.places.map((p) => p.id)).size).toBe(data.places.length);
  });

  it('keeps only data: links are https, no pictures or styling', () => {
    for (const p of data.places) {
      for (const k of ['naver', 'kakao', 'instagram', 'telegram', 'menu'] as const)
        if (p[k]) expect(p[k]).toMatch(/^https:\/\//);
      expect(Object.keys(p)).not.toContain('photo_url');
      expect(Object.keys(p)).not.toContain('color');
    }
  });

  it('shows a place once when a HayPay store is already there', () => {
    const places = [
      { id: 'shop-1', kind: 'shop' as const, name: 'A', lat: 37.4563, lng: 126.7052 },
      { id: 'shop-2', kind: 'shop' as const, name: 'B', lat: 37.46, lng: 126.71 },
    ];
    const left = withoutHayPayStores(places, [{ latitude: 37.45631, longitude: 126.70525 }]);
    expect(left.map((p) => p.id)).toEqual(['shop-2']);
    expect(metres(37.4563, 126.7052, 37.4563, 126.7052)).toBe(0);
  });

  it('calls the first phone number', () => {
    expect(firstPhone('02-6404-7774, 010-2728-1193')).toBe('0264047774');
    expect(firstPhone('')).toBeNull();
    expect(firstPhone(undefined)).toBeNull();
  });
});
