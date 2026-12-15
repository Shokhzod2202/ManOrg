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

/** Device insets are max()'d. Telegram's content inset is added once, after that max. */
const SAFE_BOTTOM = `--safe-bottom: calc(
    max(
        0px,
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
      expect(css).toContain('padding-bottom: var(--safe-bottom)');
      expect(css).toContain('height: calc(var(--tab-body) + var(--safe-bottom))');
      expect(css).toContain('bottom: var(--tab-float)');
    }
  });

  it('pads the store shell scroller for the taller bar', () => {
    expect(marketCss).toContain(
      'padding-bottom: calc(var(--tab-body) + 24px + var(--tab-float) + var(--safe-bottom))',
    );
    expect(clientPage).toContain(
      'padding: 12px 14px calc(var(--tab-float) + var(--tab-body) + var(--safe-bottom) + 34px)',
    );
  });

  it('turns viewport-fit=cover on in both apps', () => {
    expect(marketLayout).toContain("viewportFit: 'cover'");
    expect(clientLayout).toContain("viewportFit: 'cover'");
  });

  it('keeps Classic flush with the screen edge and the safe area inside the bar', () => {
    expect(themes).toContain('--tab-float: 0px');
    expect(themes).not.toContain('env(safe-area-inset-bottom)');
  });
});
