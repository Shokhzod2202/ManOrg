import { db, event, type Palette, setColors } from '@manorg/app-native';
import { mark } from '../shared';

/** The websites' four looks, with the same colours and corners (their themes.css). */
export type LookId = 'modern' | 'classic' | 'warm' | 'night';

/** What a look changes about the bars. */
export interface Bars {
  /** The tab bar floats as a rounded pill, or sits along the bottom edge. */
  floats: boolean;
  height: number;
  /** The top bar is in the main colour, with white words. */
  colouredTop: boolean;
  /** The Scan button's corners. */
  scanRadius: number;
}

const FIXED = { white: '#ffffff', black: '#101828' };

const MODERN: Palette = {
  ...FIXED,
  ink: '#101828',
  muted: '#5d6b82',
  paper: '#f2f4f8',
  card: '#ffffff',
  field: '#ffffff',
  line: '#e6e9f0',
  fieldLine: '#d3d9e4',
  main: '#2456e6',
  mainDeep: '#1a43bd',
  mainSoft: '#e8eeff',
  mainOff: '#d5dffb',
  onMain: '#ffffff',
  gold: '#e0a43a',
  goldSoft: '#fff1cc',
  goldInk: '#8a5a0b',
  red: '#b42318',
  redSoft: '#fde8e6',
  ok: '#1f5f27',
  okSoft: '#e6f4e8',
  greySoft: '#eceef2',
  bar: '#ffffff',
  onBar: '#2456e6',
  dark: false,
  cardRadius: 22,
  btnRadius: 999,
  fieldRadius: 10,
  cardLine: false,
};

export const LOOKS: { id: LookId; label: string; sub: string; colors: Palette; bars: Bars }[] = [
  {
    id: 'modern',
    label: mark('Modern'),
    sub: mark('Soft grey, raised cards, rounder'),
    colors: MODERN,
    bars: { floats: true, height: 66, colouredTop: false, scanRadius: 23 },
  },
  {
    id: 'classic',
    label: mark('Classic'),
    sub: mark('Haydar blue on white'),
    colors: {
      ...MODERN,
      ink: '#0f1a33',
      muted: '#55627a',
      paper: '#ffffff',
      line: '#d9dfea',
      fieldLine: '#c6cede',
      main: '#0b3a8c',
      mainDeep: '#082c6b',
      mainSoft: '#e7eefb',
      mainOff: '#cfdcf4',
      onBar: '#0b3a8c',
      cardRadius: 10,
      btnRadius: 8,
      fieldRadius: 8,
      cardLine: true,
    },
    bars: { floats: false, height: 58, colouredTop: true, scanRadius: 12 },
  },
  {
    id: 'warm',
    label: mark('Warm'),
    sub: mark('Cream and terracotta'),
    colors: {
      ...MODERN,
      ink: '#2d1e12',
      muted: '#7a6450',
      paper: '#f8f2e8',
      card: '#fffdf9',
      field: '#fffaf3',
      line: '#eadfce',
      fieldLine: '#dccbb3',
      main: '#b4532a',
      mainDeep: '#8f3f1d',
      mainSoft: '#f8e6da',
      mainOff: '#efd3c4',
      gold: '#c58b2a',
      goldSoft: '#fbefd6',
      greySoft: '#efe7dc',
      bar: '#fffdf9',
      onBar: '#b4532a',
      cardRadius: 20,
      btnRadius: 14,
      fieldRadius: 12,
      headingFont: 'Fraunces_600SemiBold',
    },
    bars: { floats: true, height: 66, colouredTop: false, scanRadius: 18 },
  },
  {
    id: 'night',
    label: mark('Night'),
    sub: mark('Dark, easy on the eyes at night'),
    colors: {
      ...MODERN,
      ink: '#e8edf5',
      muted: '#98a3b8',
      paper: '#0b1018',
      card: '#161d29',
      field: '#10161f',
      line: '#273142',
      fieldLine: '#36435a',
      main: '#79a2ff',
      mainDeep: '#a7c1ff',
      mainSoft: '#1d2a45',
      mainOff: '#24324f',
      onMain: '#0b1018',
      goldSoft: '#3a2e14',
      goldInk: '#f2c46d',
      red: '#ff8a80',
      redSoft: '#3d1a1a',
      ok: '#7fd39b',
      okSoft: '#15301f',
      greySoft: '#222b3a',
      bar: '#161d29',
      onBar: '#79a2ff',
      dark: true,
      cardLine: true,
    },
    bars: { floats: true, height: 66, colouredTop: false, scanRadius: 23 },
  },
];

const KEY = 'look';
const known = (v: string | null) => LOOKS.find((l) => l.id === v);
export const lookChanged = event<LookId>();

/** The look chosen on this phone, as in the websites; Modern until then. */
export const look = () => known(db.get(KEY)) ?? LOOKS[0]!;
export function setLook(id: LookId): void {
  db.set(KEY, id);
  setColors(look().colors);
  lookChanged.fire(id);
}
export const startLook = (): void => setColors(look().colors);
