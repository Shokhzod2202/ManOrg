import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ko } from './i18n/ko';
import { uz } from './i18n/uz';
import { ru } from './i18n/ru';

/**
 * Decided 2026-12-16 (owner): docs/critical-flows.md names the buttons every store and
 * distributor relies on. This fails when one of the tier 1 buttons (order, confirm, deliver,
 * receive) disappears from its file or loses a translation, so removing or renaming one is
 * always a conscious change that updates that page in the same pull request.
 */
const SRC = join(__dirname, '..');
const DOC = join(__dirname, '../../../../docs/critical-flows.md');

/** [file under src, test id, English label or null] */
const TIER_1: [string, string, string | null][] = [
  // 1. A store places an order.
  ['components/order-form.tsx', 'review-open', null],
  ['components/order-form.tsx', 'place-order', 'Place order'],
  ['components/order-review-sheet.tsx', 'review', null],
  ['components/order-review-sheet.tsx', 'review-foot', null],
  ['app/app/suppliers/own/[id]/order/page.tsx', 'order-and-generate', null],
  // 2. The distributor sees, processes and confirms it.
  ['components/seller-orders.tsx', 'process-order', null],
  ['components/order-detail.tsx', 'order-next', 'Start processing'],
  ['components/order-process.tsx', 'confirm-order', 'Check and confirm'],
  // 3. The distributor delivers it and the store approves and receives it.
  ['components/order-process.tsx', 'complete-delivery', 'Complete the Delivery'],
  ['components/invoices.tsx', 'invoice-approve', null],
];

describe('critical flows (docs/critical-flows.md)', () => {
  it('has the guide that agents read before touching these flows', () => {
    expect(existsSync(DOC)).toBe(true);
  });

  it.each(TIER_1)('%s keeps the %s button', (file, testId, label) => {
    const path = join(SRC, file);
    expect(existsSync(path), `${file} is listed in docs/critical-flows.md`).toBe(true);
    const src = readFileSync(path, 'utf8');
    expect(src).toContain(`data-testid="${testId}"`);
    if (label) expect(src).toContain(`t('${label}'`);
  });

  it('names every tier 1 file in the guide', () => {
    const doc = readFileSync(DOC, 'utf8');
    for (const [file] of TIER_1) {
      const short = file.startsWith('app/') ? file.slice(0, file.lastIndexOf('/')) : file;
      expect(doc, `docs/critical-flows.md mentions ${short}`).toContain(short);
    }
  });

  it('has Korean, Uzbek and Russian for every tier 1 label', () => {
    for (const [, , label] of TIER_1) {
      if (!label) continue;
      for (const [name, dict] of [
        ['ko', ko],
        ['uz', uz],
        ['ru', ru],
      ] as const)
        expect((dict as Record<string, string>)[label], `${name}: ${label}`).toBeTruthy();
    }
  });
});
