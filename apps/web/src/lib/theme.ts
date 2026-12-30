/**
 * Decided 2026-12-03: four looks for the app, chosen in Settings and kept on this device. Modern
 * is the default for everyone (product owner, 2026-12-03); Classic stays as a choice. Each theme only changes the colour and shape
 * tokens in globals.css (`:root[data-theme=…]`), so every screen follows it.
 */
export type ThemeId = 'classic' | 'modern' | 'bakery' | 'night';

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
    id: 'classic',
    label: 'Classic',
    sub: 'Haydar blue on white',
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
    id: 'modern',
    label: 'Modern',
    sub: 'Soft grey, raised cards, rounder',
    preview: {
      bg: '#f2f4f8',
      card: '#ffffff',
      field: '#f7f8fb',
      primary: '#2456e6',
      ink: '#101828',
    },
    bar: '#f2f4f8',
  },
  {
    id: 'bakery',
    label: 'Bakery',
    sub: 'Warm cream and terracotta',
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
    label: 'Night',
    sub: 'Dark, easy on the eyes at night',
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
/** Classic is globals.css as it is: the one look without a data-theme attribute. */
const BARE: ThemeId = 'classic';
export const THEME_KEY = 'manorg.theme';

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
  if (id === BARE) root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', id);
  const bar = THEMES.find((x) => x.id === id)?.bar;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar ?? '#0b3a8c');
}

/**
 * Also marks a page the phone app shows, which has its own bars (decided 2026-12-29).
 * Runs in <head> before the page paints, so a chosen theme never flashes the default one first.
 * Plain ES5 with the theme ids inlined: it runs before any bundle.
 */
export const THEME_BOOT = `(function(){var t=${JSON.stringify(DEFAULT_THEME)};try{var s=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});if(${JSON.stringify(THEMES.map((x) => x.id))}.indexOf(s)>=0)t=s;}catch(e){}if(t!==${JSON.stringify(
  BARE,
)})document.documentElement.setAttribute('data-theme',t);if(window.__HAYDAR_APP__)document.documentElement.setAttribute('data-in-app','');})();`;
