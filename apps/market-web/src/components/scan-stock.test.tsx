import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { setLocale } from '../lib/i18n';
import { NeedsCountBadge, ScanConfirm, ScanHistory, ScanMoves } from './scan-stock';

describe('Scan stock actions', () => {
  it('puts Stock in and Log Count on the first row, Write off and Sold on the second', () => {
    setLocale('en');
    const html = renderToStaticMarkup(<ScanMoves mode="count" onMode={() => undefined} />);
    expect(html).toContain('data-testid="scan-moves"');
    const order = [...html.matchAll(/data-testid="scan-move-(\w+)"/g)].map((m) => m[1]);
    expect(order).toEqual(['receive', 'count', 'waste', 'sale']);
    expect(html).toContain('>Log Count<');
    expect(html).toContain('>Stock in<');
    expect(html).toContain('>Write off<');
    expect(html).toContain('>Sold<');
    // The selected action is the solid button; the others stay ghost.
    expect(html).toMatch(
      /data-testid="scan-move-count"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-testid="scan-move-count"/,
    );
    expect(html).toContain('class="ghost"');
    expect(html).not.toMatch(
      /data-testid="scan-move-count"[^>]*ghost|ghost[^>]*data-testid="scan-move-count"/,
    );
  });

  it('history starts collapsed and shows how many rows it holds', () => {
    setLocale('en');
    const lots = Array.from({ length: 12 }, (_, i) => ({
      id: `l${i}`,
      quantity: i === 0 ? -1 : 1,
      expiresOn: i === 0 ? null : '2026-12-31',
      location: { name: 'Main' },
    }));
    const html = renderToStaticMarkup(<ScanHistory lots={lots} />);
    expect(html).toContain('>History (12)<');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="scan-history-list"');
    expect(html).not.toContain('data-testid="scan-history-list"');
    expect(html).not.toContain('No expiry date');
    expect(html).not.toContain('>-1<');
    setLocale('ko');
    expect(renderToStaticMarkup(<ScanHistory lots={lots} />)).toContain('내역 (12)');
    setLocale('uz');
    expect(renderToStaticMarkup(<ScanHistory lots={lots} />)).toContain('Tarix (12)');
    setLocale('en');
  });

  it('the confirm dialog names the action and offers Confirm and Cancel', () => {
    setLocale('en');
    const html = renderToStaticMarkup(
      <ScanConfirm
        title="Log Count"
        message="Log Count: sets total stock to 1 (now 65)"
        busy={false}
        error={null}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('data-testid="scan-confirm"');
    expect(html).toContain('Log Count: sets total stock to 1 (now 65)');
    expect(html).toContain('>Confirm<');
    expect(html).toContain('>Cancel<');
    expect(html).toContain('scan-confirm-wrap');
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
