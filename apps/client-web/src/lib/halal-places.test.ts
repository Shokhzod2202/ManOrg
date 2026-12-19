import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  distanceLabel,
  firstPhone,
  type HalalPlaces,
  metres,
  NEAR_COUNT,
  NEAR_RESTAURANTS_M,
  NEAR_STORES_M,
  nearest,
  within,
  withoutHayPayStores,
} from './halal-places';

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

describe('Near me (decided 2026-12-17)', () => {
  const home = { lat: 37.4502, lng: 126.6575 };

  it('lists every store within 5 km and every restaurant within 20 km, closest first', () => {
    const all = data.places.filter((p) => p.kind !== 'restaurant');
    const shops = within(home, all, NEAR_STORES_M);
    expect(shops.length).toBeGreaterThan(0);
    expect(shops.every((p) => p.metres <= 5000)).toBe(true);
    // Nothing within 5 km is left out, however many there are.
    expect(shops).toHaveLength(
      nearest(home, all, all.length).filter((p) => p.metres <= 5000).length,
    );
    for (let i = 1; i < shops.length; i++)
      expect(shops[i]!.metres).toBeGreaterThanOrEqual(shops[i - 1]!.metres);
    const food = within(
      home,
      data.places.filter((p) => p.kind === 'restaurant'),
      NEAR_RESTAURANTS_M,
    );
    expect(food.length).toBeGreaterThan(0);
    expect(food.every((p) => p.kind === 'restaurant' && p.metres <= 20_000)).toBe(true);
    expect(NEAR_COUNT.mosques).toBe(25);
  });

  it('writes distances people read at a glance', () => {
    expect(distanceLabel(3)).toBe('10 m');
    expect(distanceLabel(347)).toBe('350 m');
    expect(distanceLabel(1234)).toBe('1.2 km');
    expect(distanceLabel(15_400)).toBe('15 km');
  });

  it('ships the South Korea mosque list in the same shape (decided 2026-12-18)', () => {
    const m = JSON.parse(
      readFileSync(join(__dirname, '../../public/mosques.json'), 'utf8'),
    ) as HalalPlaces;
    expect(m.places.length).toBe(217);
    expect(new Set(m.places.map((p) => p.id)).size).toBe(m.places.length);
    for (const p of m.places) {
      expect(p.kind).toBe('mosque');
      expect(p.name.trim()).not.toBe('');
      // Inside South Korea, Jeju included.
      expect(p.lat).toBeGreaterThan(33);
      expect(p.lat).toBeLessThan(39);
      expect(p.lng).toBeGreaterThan(124);
      expect(p.lng).toBeLessThan(132);
      for (const url of [p.naver, p.kakao, p.instagram, p.telegram, p.website]) {
        if (url) expect(url).toMatch(/^https:\/\//);
      }
    }
  });

  it('carries no bank or donation details (decided 2026-12-18, owner: not shown for now)', () => {
    const raw = readFileSync(join(__dirname, '../../public/mosques.json'), 'utf8');
    const m = JSON.parse(raw) as HalalPlaces & Record<string, unknown>;
    expect(m).not.toHaveProperty('bankDonationDisclaimer');
    for (const p of m.places) {
      expect(Object.keys(p).sort()).toEqual(
        Object.keys(p)
          .filter((k) =>
            [
              'id',
              'kind',
              'name',
              'lat',
              'lng',
              'address',
              'phone',
              'hours',
              'about',
              'naver',
              'kakao',
              'instagram',
              'telegram',
              'website',
            ].includes(k),
          )
          .sort(),
      );
      expect(p.about ?? '').not.toMatch(/bank|account|donat|계좌|후원|기부|пожертв|xayriya/i);
    }
  });
});

describe('one shop shows once (decided 2026-12-17)', () => {
  it('drops a place with the HayPay store’s name a little further away', () => {
    const place = {
      id: 'p',
      kind: 'shop' as const,
      name: 'Shohona Halal Mart',
      lat: 37.4517,
      lng: 126.6575,
    };
    const other = { ...place, id: 'q', name: 'Seoul Halal Food' };
    const store = { name: 'SHOHONA HALAL MART', latitude: 37.4502, longitude: 126.6575 };
    expect(withoutHayPayStores([place, other], [store]).map((p) => p.id)).toEqual(['q']);
  });
});

describe('place pin letters (decided 2026-12-19)', () => {
  it('takes the first letter, skipping brackets and numbers', async () => {
    const { initial } = await import('./halal-places');
    expect(initial('Tashkent restaurant')).toBe('T');
    expect(initial('(Ассорти) bakery')).toBe('А');
    expect(initial('7 days mart')).toBe('D');
    expect(initial('할랄 마트')).toBe('할');
    expect(initial('ömür')).toBe('Ö');
    expect(initial('123')).toBe('•');
  });
});

describe('search by name (decided 2026-12-19)', () => {
  it('finds names that contain the words, starts first, closest first', async () => {
    const { searchPlaces } = await import('./halal-places');
    const pts = [
      { name: 'Tashkent restaurant', lat: 37.45, lng: 126.65 },
      { name: 'Samarkand Halal Food', lat: 37.4, lng: 126.7 },
      { name: 'Samarkand', lat: 37.46, lng: 126.66 },
      { name: "O'zbegim Choyxona", lat: 37.5, lng: 126.7 },
    ];
    const near = { lat: 37.455, lng: 126.655 };
    expect(searchPlaces('samar', pts, near).map((p) => p.name)).toEqual([
      'Samarkand',
      'Samarkand Halal Food',
    ]);
    expect(searchPlaces('food', pts, near).map((p) => p.name)).toEqual(['Samarkand Halal Food']);
    expect(searchPlaces('ozbeg', pts, null).map((p) => p.name)).toEqual(["O'zbegim Choyxona"]);
    expect(Number.isNaN(searchPlaces('tash', pts, null)[0]!.metres)).toBe(true);
    expect(searchPlaces('  ', pts, near)).toEqual([]);
  });

  it('finds real places from the map list', async () => {
    const { searchPlaces } = await import('./halal-places');
    expect(searchPlaces('tashkent', data.places, null).length).toBeGreaterThan(0);
  });
});
