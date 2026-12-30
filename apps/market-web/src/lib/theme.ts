import { mark } from './mark';
/**
 * Decided 2026-12-08 (owner): the store app gets the Bakery app's looks. Modern is the default
 * (globals.css as it is); Classic, Warm and Night change colour and shape tokens and some
 * structure (themes.css). The choice is kept on this device, as in the Bakery app.
 */
export type ThemeId = 'modern' | 'classic' | 'warm' | 'night';

export interface ThemeInfo {
  id: ThemeId;
  label: string;
  sub: string;
  /** Colours for the small preview in Settings: canvas, card, field, button, ink. */
  preview: { bg: string; card: string; field: string; primary: string; ink: string };
  /** The browser bar colour on phones. */
  bar: string;
}

export const THEMES: ThemeInfo[] = [
  {
    id: 'modern',
    label: mark('Modern'),
    sub: mark('Soft grey, raised cards, rounder'),
    preview: {
      bg: '#f2f4f8',
      card: '#ffffff',
      field: '#ffffff',
      primary: '#2456e6',
      ink: '#101828',
    },
    bar: '#f2f4f8',
  },
  {
    id: 'classic',
    label: mark('Classic'),
    sub: mark('Haydar blue on white'),
    preview: {
      bg: '#ffffff',
      card: '#ffffff',
      field: '#ffffff',
      primary: '#0b3a8c',
      ink: '#0f1a33',
    },
    bar: '#0b3a8c',
  },
  {
    id: 'warm',
    label: mark('Warm'),
    sub: mark('Cream and terracotta'),
    preview: {
      bg: '#f8f2e8',
      card: '#fffdf9',
      field: '#fffaf3',
      primary: '#b4532a',
      ink: '#2d1e12',
    },
    bar: '#b4532a',
  },
  {
    id: 'night',
    label: mark('Night'),
    sub: mark('Dark, easy on the eyes at night'),
    preview: {
      bg: '#0b1018',
      card: '#161d29',
      field: '#10161f',
      primary: '#79a2ff',
      ink: '#e8edf5',
    },
    bar: '#0b1018',
  },
];

export const DEFAULT_THEME: ThemeId = 'modern';
export const THEME_KEY = 'haydar.store.theme';

export const isTheme = (v: unknown): v is ThemeId => THEMES.some((x) => x.id === v);

export function getTheme(): ThemeId {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return isTheme(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** Applies the theme now and keeps it for this device. */
export function setTheme(id: ThemeId): void {
  try {
    if (id === DEFAULT_THEME) window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, id);
  } catch {
    // Storage blocked: the theme lasts for this page only.
  }
  applyTheme(id);
}

export function applyTheme(id: ThemeId): void {
  const root = document.documentElement;
  if (id === DEFAULT_THEME) root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', id);
  const bar = THEMES.find((x) => x.id === id)?.bar ?? '#f2f4f8';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar);
}

/**
 * Also marks a page the phone app shows, which has its own bars (decided 2026-12-29).
 * Runs in <head> before the page paints, so a chosen theme never flashes the default first.
 * Plain ES5 with the ids inlined: it runs before any bundle.
 */
export const THEME_BOOT = `(function(){try{var s=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});if(${JSON.stringify(THEMES.filter((x) => x.id !== DEFAULT_THEME).map((x) => x.id))}.indexOf(s)>=0)document.documentElement.setAttribute('data-theme',s);}catch(e){}if(window.__HAYDAR_APP__)document.documentElement.setAttribute('data-in-app','');})();`;
