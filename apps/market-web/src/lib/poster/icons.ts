/** Icon paths in a 48 box. Arcs are cubics so pdf-lib can draw them. */

export interface PosterIcon {
  filled: boolean;
  /** Stroke width in viewBox units. Ignored when filled. */
  stroke: number;
  paths: string;
}

const K = 0.5522847498;

export function roundRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const c = r * K;
  return [
    `M ${x + r} ${y}`,
    `H ${x + w - r}`,
    `C ${x + w - r + c} ${y} ${x + w} ${y + c} ${x + w} ${y + r}`,
    `V ${y + h - r}`,
    `C ${x + w} ${y + h - r + c} ${x + w - r + c} ${y + h} ${x + w - r} ${y + h}`,
    `H ${x + r}`,
    `C ${x + c} ${y + h} ${x} ${y + h - r + c} ${x} ${y + h - r}`,
    `V ${y + r}`,
    `C ${x} ${y + c} ${x + c} ${y} ${x + r} ${y}`,
    'Z',
  ].join(' ');
}

export const ICONS = {
  camera: {
    filled: false,
    stroke: 3.6,
    paths: [
      'M 6 15',
      'C 6 13.343 7.343 12 9 12',
      'H 15 L 18 8 H 30 L 33 12 H 39',
      'C 40.657 12 42 13.343 42 15',
      'V 35',
      'C 42 36.657 40.657 38 39 38',
      'H 9',
      'C 7.343 38 6 36.657 6 35 Z',
      'M 31 24',
      'C 31 27.866 27.866 31 24 31',
      'C 20.134 31 17 27.866 17 24',
      'C 17 20.134 20.134 17 24 17',
      'C 27.866 17 31 20.134 31 24 Z',
    ].join(' '),
  },
  scan: {
    filled: false,
    stroke: 3.4,
    paths: [
      'M 6 16 V 9 C 6 7.343 7.343 6 9 6 H 16',
      'M 32 6 H 39 C 40.657 6 42 7.343 42 9 V 16',
      'M 42 32 V 39 C 42 40.657 40.657 42 39 42 H 32',
      'M 16 42 H 9 C 7.343 42 6 40.657 6 39 V 32',
      'M 14 16 V 32 M 20 16 V 32 M 26 16 V 32 M 31 16 V 32 M 35 16 V 32',
    ].join(' '),
  },
  gift: {
    filled: false,
    stroke: 3.4,
    paths: [
      roundRectPath(7, 18, 34, 9, 2.5),
      'M 10 27 V 41 C 10 42.1 10.9 43 12 43 H 36 C 37.1 43 38 42.1 38 41 V 27',
      'M 24 18 V 43',
      'M 24 18 C 21 10 12 10 12 14.5 C 12 19 19 18 24 18 Z',
      'M 24 18 C 27 10 36 10 36 14.5 C 36 19 29 18 24 18 Z',
    ].join(' '),
  },
  bank: {
    filled: false,
    stroke: 3.4,
    paths:
      'M 6 19 L 24 7 L 42 19 Z M 11 22 V 35 M 20 22 V 35 M 28 22 V 35 M 37 22 V 35 M 6 40 H 42',
  },
  send: {
    filled: true,
    stroke: 0,
    paths: [
      'M 40.6 8.2 L 6.9 21.3',
      'C 4.6 22.2 4.6 23.5 6.5 24.1',
      'L 15.1 26.8 L 18.4 36.9',
      'C 18.8 38 18.6 38.5 19.8 38.5',
      'C 20.7 38.5 21.1 38.1 21.6 37.6',
      'L 25.8 33.5 L 34.5 39.9',
      'C 36.1 40.8 37.3 40.3 37.7 38.4',
      'L 43.4 11.5',
      'C 44 9.2 42.5 8.1 40.5 8.9 Z',
      'M 18.4 25.9 L 35.6 15',
      'C 36.4 14.5 37.2 14.8 36.6 15.3',
      'L 23.3 28.1 L 22.8 35.1 Z',
    ].join(' '),
  },
} satisfies Record<string, PosterIcon>;

export type IconName = keyof typeof ICONS;
