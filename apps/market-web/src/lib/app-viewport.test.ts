import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  APP_VIEWPORT_BOOT,
  measureViewport,
  shouldMarkIosStandalone,
  STANDALONE_BOTTOM_FLOOR_PX,
} from './app-viewport';

const here = dirname(fileURLToPath(import.meta.url));

describe('measureViewport', () => {
  it('uses visualViewport.height when it is set', () => {
    expect(measureViewport({ innerHeight: 900, visualHeight: 800.4, offsetTop: 0 })).toEqual({
      height: 800,
      top: 0,
    });
  });

  it('falls back to innerHeight when the visual viewport is missing or zero', () => {
    expect(measureViewport({ innerHeight: 844.2, visualHeight: null, offsetTop: 0 })).toEqual({
      height: 844,
      top: 0,
    });
    expect(measureViewport({ innerHeight: 844, visualHeight: 0, offsetTop: 0 }).height).toBe(844);
  });

  it('keeps a positive visualViewport offset so the shell can follow a shifted page', () => {
    expect(measureViewport({ innerHeight: 844, visualHeight: 800, offsetTop: 47.2 })).toEqual({
      height: 800,
      top: 47,
    });
    expect(measureViewport({ innerHeight: 844, visualHeight: 844, offsetTop: -2 }).top).toBe(0);
  });
});

const iphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

describe('shouldMarkIosStandalone', () => {
  it('marks an iPhone when navigator.standalone is true', () => {
    expect(
      shouldMarkIosStandalone({
        ua: iphone,
        platform: 'iPhone',
        maxTouchPoints: 5,
        navigatorStandalone: true,
        displayModeStandalone: false,
      }),
    ).toBe(true);
  });

  it('marks an iPhone when only the display-mode media query matches', () => {
    expect(
      shouldMarkIosStandalone({
        ua: iphone,
        platform: 'iPhone',
        maxTouchPoints: 5,
        navigatorStandalone: false,
        displayModeStandalone: true,
      }),
    ).toBe(true);
  });

  it('does not mark iOS Safari in the browser, or an Android home-screen app', () => {
    expect(
      shouldMarkIosStandalone({
        ua: iphone,
        platform: 'iPhone',
        maxTouchPoints: 5,
        navigatorStandalone: false,
        displayModeStandalone: false,
      }),
    ).toBe(false);
    expect(
      shouldMarkIosStandalone({
        ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/138.0.0.0 Mobile',
        platform: 'Linux armv8l',
        maxTouchPoints: 5,
        navigatorStandalone: false,
        displayModeStandalone: true,
      }),
    ).toBe(false);
  });

  it('treats an iPad that reports itself as a Mac as iOS', () => {
    expect(
      shouldMarkIosStandalone({
        ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
        navigatorStandalone: true,
        displayModeStandalone: false,
      }),
    ).toBe(true);
  });
});

describe('APP_VIEWPORT_BOOT', () => {
  it('is the same file in the store app and the client app', () => {
    const client = readFileSync(join(here, '../../../client-web/src/lib/app-viewport.ts'), 'utf8');
    const market = readFileSync(join(here, 'app-viewport.ts'), 'utf8');
    expect(client).toBe(market);
  });

  it('names the 20px floor the stylesheet uses', () => {
    expect(STANDALONE_BOTTOM_FLOOR_PX).toBe(20);
  });

  function boot(opts: {
    visual: number | null;
    inner: number;
    offsetTop?: number;
    ua: string;
    platform: string;
    touch: number;
    standalone: boolean;
    displayMode: boolean;
  }) {
    const classes = new Set<string>();
    const style = new Map<string, string>();
    const listeners: Record<string, () => void> = {};
    const vv =
      opts.visual == null
        ? null
        : {
            height: opts.visual,
            offsetTop: opts.offsetTop ?? 0,
            addEventListener(type: string, fn: () => void) {
              listeners[`vv:${type}`] = fn;
            },
          };
    const sandbox = {
      window: {} as Record<string, unknown>,
      document: {
        documentElement: {
          style: { setProperty: (name: string, value: string) => style.set(name, value) },
          classList: { add: (name: string) => classes.add(name) },
        },
      },
      navigator: {
        userAgent: opts.ua,
        platform: opts.platform,
        maxTouchPoints: opts.touch,
        standalone: opts.standalone,
      },
    };
    sandbox.window = {
      visualViewport: vv,
      innerHeight: opts.inner,
      addEventListener(type: string, fn: () => void) {
        listeners[type] = fn;
      },
      matchMedia: () => ({ matches: opts.displayMode }),
      document: sandbox.document,
      navigator: sandbox.navigator,
    };
    runInNewContext(APP_VIEWPORT_BOOT, sandbox);
    return { classes, style, listeners, flag: sandbox.window.__haydarAppViewport };
  }

  it('sets --app-height from the visual viewport and listens for the viewport events', () => {
    const ran = boot({
      visual: 800.6,
      inner: 900,
      offsetTop: 12.4,
      ua: iphone,
      platform: 'iPhone',
      touch: 5,
      standalone: false,
      displayMode: false,
    });
    expect(ran.style.get('--app-height')).toBe('801px');
    expect(ran.style.get('--app-top')).toBe('12px');
    expect(ran.classes.has('has-app-height')).toBe(true);
    expect(ran.classes.has('ios-standalone')).toBe(false);
    expect(ran.listeners).toHaveProperty('resize');
    expect(ran.listeners).toHaveProperty('orientationchange');
    expect(ran.listeners).toHaveProperty('vv:resize');
    expect(ran.listeners).toHaveProperty('vv:scroll');
    expect(ran.flag).toBe(1);
  });

  it('adds ios-standalone only for an iOS home-screen launch', () => {
    const ios = boot({
      visual: 844,
      inner: 844,
      ua: iphone,
      platform: 'iPhone',
      touch: 5,
      standalone: true,
      displayMode: false,
    });
    expect(ios.classes.has('ios-standalone')).toBe(true);

    const android = boot({
      visual: null,
      inner: 800,
      ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/138.0.0.0 Mobile',
      platform: 'Linux armv8l',
      touch: 5,
      standalone: false,
      displayMode: true,
    });
    expect(android.style.get('--app-height')).toBe('800px');
    expect(android.classes.has('ios-standalone')).toBe(false);
    expect(android.listeners['vv:resize']).toBeUndefined();
  });
});
