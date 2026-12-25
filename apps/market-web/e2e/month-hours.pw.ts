import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, seoulDay, THEMES } from './mock-api';

/**
 * Decided 2026-12-26 (owner): hours by month as in the Bakery app. Admins log salary advances,
 * only the owner sees hourly pay, Managers and staff read their own month.
 */
const SHOTS = resolve(process.env.SHOTS_DIR ?? resolve(process.cwd(), '../../docs/store-hours'));
const today = seoulDay();
const month = today.slice(0, 7);

function person(id: string, name: string, owner: boolean, over: object = {}) {
  return {
    employee: { id, name },
    removedOn: null,
    minutes: 975,
    daysWorked: 2,
    unfinished: 1,
    openSince: [`${month}-01T00:02:00.000Z`],
    days: [
      { date: `${month}-01`, minutes: 480, shifts: 1 },
      { date: `${month}-02`, minutes: 495, shifts: 2 },
    ],
    advances: {
      total: 200_000,
      items: [
        { id: 'a1', amount: 200_000, paidOn: `${month}-01`, note: 'Rent', cancelledAt: null },
        { id: 'a2', amount: 50_000, paidOn: `${month}-01`, note: null, cancelledAt: today },
      ],
    },
    hourlyRate: owner ? 12_000 : null,
    laborCost: owner ? 195_000 : null,
    ...over,
  };
}

async function mockHours(page: Page, owner: boolean, only = false) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const months: (string | null)[] = [];
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (/salary-advances|hourly-rate/.test(path)) {
      calls.push({ method: req.method(), path, body: req.postDataJSON() });
      return json({});
    }
    if (path === '/punch/card')
      return json({
        serverTime: new Date().toISOString(),
        status: 'off',
        allowedActions: ['start'],
        current: null,
        todayPlan: null,
        outsideNotice: null,
      });
    if (path !== '/work-hours') return route.fallback();
    const asked = url.searchParams.get('month');
    months.push(asked);
    const m = asked ?? month;
    const people =
      m === month
        ? [
            person('u-mal', 'Malika', owner),
            ...(only
              ? []
              : [
                  person('u-bek', 'Bekzod', owner, {
                    unfinished: 0,
                    openSince: [],
                    advances: { total: 0, items: [] },
                  }),
                ]),
          ]
        : [];
    return json({
      month: m,
      from: `${m}-01`,
      to: `${m}-28`,
      today,
      timezone: 'Asia/Seoul',
      people,
      totals: { minutes: 975 * people.length, advances: people.length ? 200_000 : 0 },
    });
  });
  return { calls, months };
}

const open = async (page: Page) => {
  await page.goto('/app/shifts');
  await page.getByTestId('shifts-hours').click();
  return page.getByTestId('hours');
};

for (const theme of THEMES)
  test(`the owner reads the month, logs an advance and sets hourly pay (${theme})`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme, role: 'admin' });
    const { calls } = await mockHours(page, true);
    await page.setViewportSize({ width: 390, height: 844 });
    const hours = await open(page);
    await expect(hours.getByTestId('hours-person')).toHaveCount(2);
    await expect(hours).toContainText('32 h 30');
    await page.screenshot({ path: `${SHOTS}/month-${theme}.png` });
    await hours.getByRole('button', { name: /Malika/ }).click();
    await expect(hours).toContainText('Not ended: started');
    await expect(hours.getByTestId('advance')).toHaveCount(2);

    await hours.getByLabel('Amount (₩)').fill('150000');
    await hours.getByLabel('Note (optional)').fill('Before the holiday');
    await hours.getByRole('button', { name: 'Log advance' }).click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog).toContainText('Malika');
    await expect(dialog).toContainText('150,000');
    if (theme === 'modern') await page.screenshot({ path: `${SHOTS}/advance-confirm.png` });
    await page.getByTestId('confirm-yes').click();
    await expect(hours.getByLabel('Amount (₩)')).toHaveValue('');

    await hours.getByRole('button', { name: /^Cancel the/ }).click();
    await expect(dialog).toContainText('no longer counts');
    await page.getByTestId('confirm-yes').click();
    await expect(dialog).toHaveCount(0);

    const pay = hours.getByTestId('hourly-pay');
    await expect(pay).toContainText('195,000');
    await expect(pay.getByRole('button', { name: 'Save' })).toBeDisabled();
    await pay.getByLabel('Won per hour').fill('13000');
    await pay.getByRole('button', { name: 'Save' }).click();
    await expect(pay).toContainText('It applies from now on.');
    await hours.getByRole('button', { name: /Malika/ }).evaluate((el) => el.scrollIntoView());
    await page.screenshot({ path: `${SHOTS}/person-${theme}.png`, fullPage: false });
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/salary-advances',
        body: {
          employeeId: 'u-mal',
          amount: 150_000,
          paidOn: today > `${month}-28` ? `${month}-28` : today,
          note: 'Before the holiday',
        },
      },
      { method: 'POST', path: '/salary-advances/a1/cancel', body: {} },
      { method: 'PUT', path: '/employees/u-mal/hourly-rate', body: { hourlyRate: 13_000 } },
    ]);
  });

test('the month before, and back; never past this month', async ({ page }) => {
  await mockStore(page, { role: 'admin' });
  const { months } = await mockHours(page, true);
  await page.setViewportSize({ width: 360, height: 640 });
  const hours = await open(page);
  await expect(hours.getByTestId('hours-person')).toHaveCount(2);
  await expect(hours.getByRole('button', { name: 'Next month' })).toBeDisabled();
  const now = await hours.getByTestId('hours-month').textContent();
  await hours.getByRole('button', { name: 'Previous month' }).click();
  await expect(hours).toContainText('No hours this month yet.');
  await expect(hours.getByTestId('hours-month')).not.toHaveText(now!);
  await hours.getByRole('button', { name: 'Next month' }).click();
  await expect(hours.getByTestId('hours-person')).toHaveCount(2);
  await expect(hours.getByRole('button', { name: 'Next month' })).toBeDisabled();
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  expect(months).toContain(d.toISOString().slice(0, 7));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const role of ['manager', 'employee'] as const)
  test(`a ${role} reads their own month and changes nothing`, async ({ page }) => {
    await mockStore(page, { role });
    await mockHours(page, false, true);
    await page.setViewportSize({ width: 390, height: 844 });
    const hours = await open(page);
    // Their own month, already open, with nothing to change.
    await expect(hours).toContainText('Days worked');
    await expect(hours.getByTestId('advance')).toHaveCount(2);
    await expect(hours.getByRole('button', { name: 'Log advance' })).toHaveCount(0);
    await expect(hours.getByRole('button', { name: /^Cancel the/ })).toHaveCount(0);
    await expect(hours.getByTestId('hourly-pay')).toHaveCount(0);
    if (role === 'manager') {
      await hours.evaluate((el) => el.scrollIntoView());
      await page.screenshot({ path: `${SHOTS}/my-hours.png` });
    }
  });
