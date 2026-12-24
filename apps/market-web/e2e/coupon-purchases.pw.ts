import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-24 (owner): coupon purchases apart from purchase transfers. A coupon a bank
 * SMS approved waits in "To glance at" until "Looks right" or "Something's wrong" (on hold, with a
 * note); the history goes by day, week or month.
 */
const DIR = join(__dirname, '../../../docs/coupon-purchases');
mkdirSync(DIR, { recursive: true });
const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

const base = {
  receiptNo: 'C-0001',
  status: 'approved',
  senderName: 'TASHTEMIROV J',
  reviewedAt: null,
  reviewedBy: null,
  rejectReason: null,
  amountDiffers: false,
  proof: null,
  glancedAt: null,
  held: null,
};
const SMS_COUPON = {
  ...base,
  id: '11111111-1111-4111-8111-111111111111',
  client: { userId: 'u1', name: 'Tashtemirov Javohir' },
  price: 50000,
  value: 55000,
  state: 'to_glance',
  sentAt: '2026-12-24T04:10:00Z',
  autoApproved: true,
  sms: {
    amount: 50000,
    depositor: 'TASHTEMIRO',
    receivedAt: '2026-12-24T04:10:40Z',
    matchKind: 'truncated',
    matchScore: 100,
  },
};
const HAND = {
  ...base,
  id: '22222222-2222-4222-8222-222222222222',
  client: { userId: 'u2', name: 'Kim Jisoo' },
  price: 10000,
  value: 12000,
  state: 'approved',
  sentAt: '2026-12-24T02:00:00Z',
  autoApproved: false,
  reviewedAt: '2026-12-24T02:05:00Z',
  reviewedBy: 'Shokhzod',
  senderName: '김지수',
  sms: null,
};
const REJECTED = {
  ...base,
  id: '33333333-3333-4333-8333-333333333333',
  client: { userId: 'u3', name: 'Dilnoza' },
  price: 10000,
  value: 12000,
  status: 'rejected',
  state: 'rejected',
  sentAt: '2026-12-24T01:00:00Z',
  autoApproved: false,
  reviewedBy: 'Shokhzod',
  reviewedAt: '2026-12-24T01:30:00Z',
  rejectReason: 'No money came in',
  sms: null,
};

for (const theme of THEMES) {
  test(`coupon purchases: glance, hold and history (${theme})`, async ({ page }) => {
    let held: string | null = null;
    let glanced = false;
    const asked: string[] = [];
    const glances: unknown[] = [];
    await mockStore(page, { theme });
    await page.route('**/api/v1/checkout/coupon-orders**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/glance')) {
        const body = route.request().postDataJSON() as { result: string; note?: string };
        glances.push(body);
        if (body.result === 'something_wrong') held = body.note ?? '';
        else glanced = true;
        return route.fulfill(json({ order: { id: SMS_COUPON.id, state: 'approved' } }));
      }
      asked.push(url.search);
      const filter = url.searchParams.get('filter') ?? 'all';
      const smsNow = glanced
        ? { ...SMS_COUPON, state: 'approved', glancedAt: '2026-12-24T05:00:00Z' }
        : held !== null
          ? {
              ...SMS_COUPON,
              state: 'on_hold',
              held: { at: '2026-12-24T05:00:00Z', by: 'Shokhzod', note: held },
            }
          : SMS_COUPON;
      const all = [smsNow, HAND, REJECTED];
      const items =
        filter === 'to_glance'
          ? all.filter((i) => i.state === 'to_glance')
          : filter === 'on_hold'
            ? all.filter((i) => i.state === 'on_hold')
            : filter === 'rejected'
              ? [REJECTED]
              : filter === 'approved'
                ? [smsNow, HAND]
                : all;
      const period = url.searchParams.get('period') ?? 'day';
      return route.fulfill(
        json({
          period,
          day: '2026-12-24',
          from: period === 'week' ? '2026-12-21' : period === 'month' ? '2026-12-01' : '2026-12-24',
          to: period === 'week' ? '2026-12-27' : period === 'month' ? '2026-12-31' : '2026-12-24',
          filter,
          items,
          summary: {
            bought: 2,
            received: 60000,
            valueGiven: 67000,
            used: 21000,
            unused: 46000,
            rejected: 1,
          },
          open: { toGlance: held === null && !glanced ? 1 : 0, onHold: held && !glanced ? 1 : 0 },
        }),
      );
    });
    await page.route('**/api/v1/checkout/coupon-offers', (route) =>
      route.fulfill(json({ offers: [{ id: 'o1', price: 50000, value: 55000, active: true }] })),
    );
    await page.route('**/api/v1/checkout/coupon-groups', (route) =>
      route.fulfill(json({ group: null })),
    );
    await page.route('**/api/v1/checkout/owned-stores', (route) =>
      route.fulfill(json({ stores: [] })),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/checkout?tab=coupons');

    const glance = page.getByTestId('coupon-glance');
    await expect(glance).toBeVisible();
    await expect(glance.getByTestId('coupon-row')).toHaveCount(1);
    await expect(glance.getByTestId('coupon-sms')).toContainText('TASHTEMIRO');
    await expect(page.getByTestId('coupon-summary')).toContainText('60,000');
    await expect(page.getByTestId('coupon-summary')).toContainText('46,000');
    await glance.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 0));
    await glance.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: join(DIR, `glance-${theme}.png`) });

    // Something's wrong needs a note, then puts the coupon on hold.
    await glance.getByTestId('coupon-something-wrong').click();
    await glance.getByTestId('coupon-hold-note').fill('Bank shows 45,000');
    await glance.getByTestId('coupon-hold-confirm').click();
    await expect(page.getByTestId('coupon-held').first()).toContainText('Bank shows 45,000');
    expect(glances[0]).toEqual({ result: 'something_wrong', note: 'Bank shows 45,000' });
    await expect(glance.locator('[data-state=on_hold]')).toHaveCount(1);
    await expect(glance.getByTestId('coupon-something-wrong')).toHaveCount(0);

    // Looks right ends the hold; the list empties.
    await glance.getByTestId('coupon-looks-right').click();
    expect(glances[1]).toEqual({ result: 'looks_right' });
    await expect(page.getByTestId('coupon-glance-empty')).toBeVisible();

    // History: filters and periods.
    await page.getByTestId('coupon-filter-rejected').click();
    const rows = page.getByTestId('coupon-purchases').getByTestId('coupon-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('No money came in');
    await page.getByTestId('coupon-filter-all').click();
    await page.getByTestId('coupon-period-week').click();
    await expect(page.getByTestId('coupon-range')).toContainText('–');
    expect(asked.some((q) => q.includes('period=week'))).toBe(true);
    await page.getByTestId('coupon-prev').click();
    expect(asked.some((q) => q.includes('period=week') && q.includes('day='))).toBe(true);
    await page.getByTestId('coupon-period-month').click();
    await page.getByTestId('coupon-summary').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `history-${theme}.png`) });
  });
}
