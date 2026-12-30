import { describe, expect, it } from 'vitest';
import { planRoute } from './route-plan';

const at = (id: string, latitude: number, longitude: number, time: string | null = null) => ({
  id,
  latitude,
  longitude,
  time,
});
const ids = (r: { id: string }[]) => r.map((x) => x.id).join('');

describe('the order of the day’s deliveries', () => {
  it('goes round instead of back and forth', () => {
    const start = { latitude: 37.4, longitude: 126.7 };
    const square = [
      at('c', 37.5, 126.8),
      at('a', 37.4, 126.71),
      at('d', 37.5, 126.7),
      at('b', 37.4, 126.8),
    ];
    expect(ids(planRoute(start, square))).toBe('abcd');
  });

  it('turns the round when the expected times ask for it', () => {
    const start = { latitude: 37.4, longitude: 126.7 };
    const square = [
      at('a', 37.4, 126.71, '15:00'),
      at('b', 37.4, 126.8),
      at('c', 37.5, 126.8),
      at('d', 37.5, 126.7, '09:00'),
    ];
    expect(ids(planRoute(start, square))).toBe('dcba');
  });

  it('without a start it is the shortest way through all of them', () => {
    const line = [at('b', 37.2, 127), at('d', 37.4, 127), at('a', 37.1, 127), at('c', 37.3, 127)];
    expect(['abcd', 'dcba']).toContain(ids(planRoute(null, line)));
  });

  it('keeps every stop, also two at one place, and stays quick with many', () => {
    const many = Array.from({ length: 80 }, (_, i) =>
      at(`${i}`, 37 + ((i * 37) % 17) / 50, 127 + ((i * 53) % 19) / 50),
    );
    const t = Date.now();
    const r = planRoute({ latitude: 37, longitude: 127 }, many);
    expect(Date.now() - t).toBeLessThan(2000);
    expect(new Set(r.map((x) => x.id)).size).toBe(80);
    expect(planRoute(null, [])).toEqual([]);
    expect(ids(planRoute(null, [at('x', 1, 1), at('y', 1, 1)]))).toHaveLength(2);
  });
});
