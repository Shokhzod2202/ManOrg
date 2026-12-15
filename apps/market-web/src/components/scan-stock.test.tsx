import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { setLocale } from '../lib/i18n';
import { NeedsCountBadge, ScanMoves } from './scan-stock';

describe('Scan stock actions', () => {
  it('shows Log Count beside Stock in, Sold and Write off, in the same button row', () => {
    setLocale('en');
    const html = renderToStaticMarkup(<ScanMoves mode="count" onMode={() => undefined} />);
    expect(html).toContain('data-testid="scan-moves"');
    expect(html).toContain('data-testid="scan-move-receive"');
    expect(html).toContain('data-testid="scan-move-sale"');
    expect(html).toContain('data-testid="scan-move-waste"');
    expect(html).toContain('data-testid="scan-move-count"');
    expect(html.indexOf('scan-move-count')).toBeGreaterThan(html.indexOf('scan-move-waste'));
    expect(html).toContain('>Log Count<');
    expect(html).toContain('>Stock in<');
    // The selected action is the solid button; the others stay ghost.
    expect(html).toMatch(
      /data-testid="scan-move-count"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-testid="scan-move-count"/,
    );
    expect(html).toContain('class="ghost"');
    expect(html).not.toMatch(
      /data-testid="scan-move-count"[^>]*ghost|ghost[^>]*data-testid="scan-move-count"/,
    );
  });

  it('the Needs count badge is the warn pill', () => {
    setLocale('en');
    const html = renderToStaticMarkup(<NeedsCountBadge />);
    expect(html).toContain('data-testid="needs-count"');
    expect(html).toContain('class="pill warn"');
    expect(html).toContain('Needs count');
    setLocale('ko');
    expect(renderToStaticMarkup(<NeedsCountBadge />)).toContain('재고 조사 필요');
    setLocale('uz');
    expect(renderToStaticMarkup(<NeedsCountBadge />)).toContain('Sanash kerak');
    setLocale('en');
  });
});
