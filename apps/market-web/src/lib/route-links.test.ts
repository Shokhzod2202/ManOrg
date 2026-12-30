import { describe, expect, it } from 'vitest';
import { kakaoRoute, kakaoTo } from './route-links';

const spot = (n: number) => ({ name: `S${n}`, latitude: 37 + n / 100, longitude: 127 });
const start = { name: 'Home, warehouse', latitude: 37, longitude: 126.9 };

describe('the route in KakaoMap', () => {
  it('at most five places on the way; the next link starts where the last ended', () => {
    const links = kakaoRoute(
      start,
      Array.from({ length: 8 }, (_, i) => spot(i + 1)),
    );
    expect(links.map((l) => [l.from, l.to])).toEqual([
      [1, 6],
      [7, 8],
    ]);
    expect(links[0]!.href).toBe(
      'https://map.kakao.com/link/by/car/Home%20%20warehouse,37.000000,126.900000/' +
        [1, 2, 3, 4, 5, 6].map((n) => `S${n},37.0${n}0000,127.000000`).join('/'),
    );
    expect(links[1]!.href).toContain('/car/S6,37.060000,127.000000/S7,');
  });

  it('without a start the first stop is on its own', () => {
    const links = kakaoRoute(null, [spot(1), spot(2)]);
    expect(links.map((l) => l.href)).toEqual([
      kakaoTo(spot(1)),
      'https://map.kakao.com/link/by/car/S1,37.010000,127.000000/S2,37.020000,127.000000',
    ]);
    expect(kakaoRoute(null, [])).toEqual([]);
  });
});
