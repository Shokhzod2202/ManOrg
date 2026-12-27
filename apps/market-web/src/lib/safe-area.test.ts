import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const read = (path: string) => readFileSync(path, 'utf8');

const marketCss = read(join(here, '../app/globals.css'));
const clientCss = read(join(here, '../../../client-web/src/app/globals.css'));
const clientPage = read(join(here, '../../../client-web/src/app/client.css'));
const marketLayout = read(join(here, '../app/layout.tsx'));
const clientLayout = read(join(here, '../../../client-web/src/app/layout.tsx'));
const themes = read(join(here, '../app/themes.css'));
const marketManifest = read(join(here, '../app/manifest.ts'));
const clientManifest = read(join(here, '../../../client-web/src/app/manifest.ts'));

/** Device insets are max()'d with the standalone floor. Telegram's content inset is added once. */
const SAFE_BOTTOM = `--safe-bottom: calc(
    max(
        var(--safe-bottom-floor, 0px),
        env(safe-area-inset-bottom, 0px),
        var(--tg-safe-area-inset-bottom, 0px),
        var(--safe-area-inset-bottom, 0px)
      ) +
      var(--tg-content-safe-area-inset-bottom, 0px)
  );`;

describe('tab bar safe area', () => {
  it('uses one inset formula in the store app and the client app', () => {
    expect(marketCss).toContain(SAFE_BOTTOM);
    expect(clientCss).toContain(SAFE_BOTTOM);
  });

  it('adds that inset under the tab labels and into the bar height', () => {
    for (const css of [marketCss, clientCss]) {
      // The bar has its own inset, which is --safe-bottom by default.
      expect(css).toContain('--tab-safe: var(--safe-bottom);');
      expect(css).toContain('padding-bottom: var(--tab-safe)');
      expect(css).toContain('height: calc(var(--tab-body) + var(--tab-safe))');
      expect(css).toContain('bottom: var(--tab-float)');
    }
  });

  it('drops the device inset under the floating pill in the iPhone home-screen app only', () => {
    // Decided 2026-12-27 (owner): as low as the Bakery bar. The store app's Classic keeps it.
    const lowered = '--tab-safe: var(--tg-content-safe-area-inset-bottom, 0px);';
    expect(marketCss).toContain(
      `html.ios-standalone:not([data-theme='classic']) {\n  ${lowered}\n}`,
    );
    expect(clientCss).toContain(
      `html.ios-standalone {\n  --safe-bottom-floor: 20px;\n  ${lowered}\n}`,
    );
    // Nothing that sits on the bar is left at the old height.
    for (const css of [marketCss, clientCss, clientPage])
      expect(css).not.toMatch(/var\(--tab-body\)[^;]*var\(--safe-bottom\)/);
    // Pop-ups still clear the home line.
    expect(marketCss).toContain('padding-bottom: calc(28px + var(--safe-bottom))');
    expect(clientPage).toContain('padding-bottom: calc(22px + var(--safe-bottom))');
  });

  it('pins the review sheet above the tab bar with the shared inset', () => {
    expect(marketCss).toContain('.order-review-scroll');
    expect(marketCss).toContain(
      'padding-bottom: calc(var(--tab-float) + var(--tab-body) + var(--tab-safe) + 10px)',
    );
    const block = marketCss.slice(marketCss.indexOf('.order-review-scroll'));
    expect(block).toContain('overflow-y: auto');
    expect(block).toContain('-webkit-overflow-scrolling: touch');
    expect(block).toContain('overscroll-behavior: contain');
    expect(marketCss).toContain('max-height: calc(100dvh - 48px)');
    expect(marketCss).toContain('html.has-app-height .order-review');
    expect(marketCss).toContain('var(--app-height)');
  });

  it('pads the store shell scroller for the taller bar', () => {
    expect(marketCss).toContain(
      'padding-bottom: calc(var(--tab-body) + 24px + var(--tab-float) + var(--tab-safe))',
    );
    expect(clientPage).toContain(
      'padding: 12px 14px calc(var(--tab-float) + var(--tab-body) + var(--tab-safe) + 34px)',
    );
  });

  it('turns viewport-fit=cover on in both apps', () => {
    expect(marketLayout).toContain("viewportFit: 'cover'");
    expect(clientLayout).toContain("viewportFit: 'cover'");
  });

  it('keeps Classic flush with the screen edge and the safe area inside the bar', () => {
    expect(themes).toContain('--tab-float: 0px');
    expect(themes).toContain('--tab-body: 58px');
    expect(themes).toContain('--tab-pad: 0px');
    expect(themes).not.toContain('env(safe-area-inset-bottom)');
  });

  it('matches the bakery Modern pill in both apps', () => {
    for (const css of [marketCss, clientCss]) {
      expect(css).toContain('--tab-body: 66px');
      expect(css).toContain('--tab-pad: 6px');
      expect(css).toContain('--tab-float: 10px');
      expect(css).toContain('border-radius: 26px');
      expect(css).toContain('height: 54px');
      expect(css).toContain('overflow: visible');
    }
  });

  it('gives a home-screen app a 20px floor inside the max, not added after it', () => {
    for (const css of [marketCss, clientCss]) {
      expect(css).toContain('--safe-bottom-floor: 0px');
      expect(css).toContain('@media (display-mode: standalone)');
      expect(css).toContain('html.ios-standalone');
      expect(css).toContain('--safe-bottom-floor: 20px');
      const floorAt = css.indexOf('var(--safe-bottom-floor, 0px)');
      const contentAt = css.indexOf('var(--tg-content-safe-area-inset-bottom, 0px)');
      expect(floorAt).toBeGreaterThan(-1);
      expect(contentAt).toBeGreaterThan(floorAt);
    }
  });
});

describe('visible viewport shell', () => {
  it('sizes the store phone shell with vh, dvh, fill-available and --app-height', () => {
    expect(marketCss).toContain('height: 100vh;');
    expect(marketCss).toContain('height: 100dvh;');
    expect(marketCss).toContain('@supports (height: -webkit-fill-available)');
    expect(marketCss).toContain('height: -webkit-fill-available;');
    expect(marketCss).toContain('html.has-app-height .shell');
    expect(marketCss).toContain('height: var(--app-height);');
    expect(marketCss).toContain('min-height: 0;');
    expect(marketCss).toContain('top: var(--app-top, 0px);');
    expect(marketCss).toContain('overflow: hidden;');
    expect(marketCss).toContain('overscroll-behavior: none;');
    expect(marketCss).toContain('transform: none;');
    // The nav stays outside the scroller, absolutely placed in the shell.
    expect(marketCss).toContain('position: absolute;');
  });

  it('sizes the client shell the same way and scrolls inside it', () => {
    expect(clientPage).toContain('html:has(.client-shell)');
    expect(clientPage).toContain('height: 100vh;');
    expect(clientPage).toContain('height: 100dvh;');
    expect(clientPage).toContain('@supports (height: -webkit-fill-available)');
    expect(clientPage).toContain('html.has-app-height .client-shell');
    expect(clientPage).toContain('height: var(--app-height);');
    expect(clientPage).toContain('.client-shell > .tabbar {\n  position: absolute;');
    expect(clientPage).toContain('overscroll-behavior-y: contain;');
    expect(clientPage).toContain('padding-top: max(8px, env(safe-area-inset-top));');
  });
});

describe('home-screen metadata', () => {
  it('uses an opaque status bar and viewport-fit=cover in both apps', () => {
    for (const layout of [marketLayout, clientLayout]) {
      expect(layout).toContain("statusBarStyle: 'default'");
      expect(layout).not.toContain("statusBarStyle: 'black-translucent'");
      expect(layout).toContain('APP_VIEWPORT_BOOT');
    }
  });

  it('ships matching standalone manifests', () => {
    for (const manifest of [marketManifest, clientManifest]) {
      expect(manifest).toContain("display: 'standalone'");
      expect(manifest).toContain("display_override: ['standalone', 'minimal-ui']");
      expect(manifest).not.toContain("theme_color: '#2456e6'");
    }
    // The store app stays on the paper colour. HayPay (client) uses its green for both
    // the splash and the theme colour (decided 2026-12-15).
    expect(marketManifest).toContain("'#f2f4f8'");
    expect(clientManifest).toContain("background_color: '#006347'");
    expect(clientManifest).toContain("theme_color: '#006347'");
  });
});
