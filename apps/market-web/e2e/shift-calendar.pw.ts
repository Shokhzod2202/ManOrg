import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, seoulDay, THEMES } from './mock-api';

/**
 * Decided 2026-12-26 (owner): the store's shift pages work as in the Bakery app: a calendar by day,
 * week and month, corrections to ask for and decide, and the punch editor for admins.
 */
const SHOTS = resolve(process.env.SHOTS_DIR ?? resolve(process.cwd(), '../../docs/store-shifts'));
const today = seoulDay();
const at = (day: string, time: string) => new Date(`${day}T${time}:00+09:00`).toISOString();
const PEOPLE = [
  { id: 'u-mal', name: 'Malika' },
  { id: 'u-bek', name: 'Bekzod' },
];
const event = (id: string, eventType: string, day: string, time: string, over: object = {}) => ({
  id,
  eventType,
  occurredAt: at(day, time),
  source: 'self',
  version: 1,
  ...over,
});
const plan = (day: string) => ({
  startDate: day,
  endDate: day,
  startTime: '09:00',
  endTime: '18:00',
});

/** Malika worked with a break; Bekzod came 25 minutes late yesterday and has nothing today. */
function days(who: string, from: string, to: string) {
  const list = [];
  for (let n = -40; n <= 0; n++) {
    const date = seoulDay(n);
    if (date < from || date > to) continue;
    if (who === 'u-bek' && n === 0) continue;
    const late = who === 'u-bek' && n === -1;
    list.push({
      date,
      planned: plan(date),
      sessions: [
        {
          startedAt: at(date, late ? '09:25' : '09:00'),
          endedAt: at(date, '18:00'),
          status: 'ended',
          events: [
            event(`${who}${n}a`, 'start', date, late ? '09:25' : '09:00'),
            event(`${who}${n}b`, 'pause', date, '12:30'),
            event(`${who}${n}c`, 'start', date, '13:15'),
            event(`${who}${n}d`, 'end', date, '18:00', { addedByAdmin: true, source: 'admin' }),
          ],
        },
      ],
      workedMinutes: late ? 470 : 495,
      flags: late ? [{ code: 'LATE_START', minutes: 25, message: 'Started 25 minutes late.' }] : [],
    });
  }
  return list;
}

async function mockShifts(page: Page, own: string | null = null) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  let pending = [
    {
      id: 'r1',
      employee: PEOPLE[1],
      shiftDate: today,
      original: { start: null, end: null },
      requested: { start: at(today, '09:00'), end: at(today, '18:00') },
      reason: 'My phone was off.',
    },
  ];
  if (own) pending = [];
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    const q = url.searchParams;
    const json = (body: unknown, code = 200) =>
      route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() !== 'GET') {
      calls.push({ method: req.method(), path, body: req.postDataJSON() });
      if (path.endsWith('/decision')) pending = [];
      if (path === '/punch-change-requests') {
        const b = req.postDataJSON();
        pending = [
          {
            id: 'r2',
            employee: PEOPLE[0],
            shiftDate: b.shiftDate,
            original: { start: null, end: null },
            requested: { start: b.requestedStart, end: b.requestedEnd },
            reason: b.reason,
          },
        ];
      }
      return json({}, 200);
    }
    if (path === '/dashboard/shifts' || path === '/dashboard/me')
      return json({
        employees: (own ? PEOPLE.filter((p) => p.id === own) : PEOPLE).map((employee, color) => ({
          employee,
          color,
          removedOn: null,
          days: days(employee.id, q.get('from')!, q.get('to')!),
        })),
      });
    if (path === '/punch')
      return json({ days: days(q.get('employee_id')!, q.get('from')!, q.get('to')!) });
    if (path === '/punch-change-requests') return json({ items: pending });
    if (path === '/shifts')
      return json({ items: PEOPLE.map((employee) => ({ employee, days: [] })) });
    if (path === '/punch/card')
      return json({
        serverTime: at(today, '18:05'),
        status: 'off',
        allowedActions: ['start'],
        current: null,
        todayPlan: plan(today),
        outsideNotice: own
          ? {
              action: 'end',
              occurredAt: at(today, '18:00'),
              distanceM: 900,
              shiftDate: today,
              startedAt: at(today, '09:00'),
            }
          : null,
      });
    return route.fallback();
  });
  return calls;
}

for (const theme of THEMES)
  test(`an admin reads the calendar by day, week and month (${theme})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme, role: 'admin' });
    const calls = await mockShifts(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/shifts');
    const cal = page.getByTestId('shift-calendar');
    // A phone opens on one day.
    await expect(cal.getByTestId('span-day')).toHaveAttribute('aria-selected', 'true');
    await expect(cal).toContainText('Plan 09:00–18:00');
    await expect(cal).toContainText('paused 12:30 · back 13:15');
    await expect(cal).toContainText('8 h 15 worked');
    await cal.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: `${SHOTS}/day-${theme}.png` });
    await cal.getByRole('button', { name: 'Previous' }).click();
    await expect(cal).toContainText('Started 25 minutes late.');
    // Without the plan there is nothing to be late for.
    await cal.getByLabel('Show planned shifts').click();
    await expect(cal).not.toContainText('Started 25 minutes late.');
    await cal.getByLabel('Show planned shifts').click();
    await cal.getByRole('button', { name: 'Today' }).click();
    await cal.getByTestId('span-week').click();
    await expect(cal.locator('.cal-head')).toHaveCount(8);
    // Today is whole on screen, right of the names.
    const [head, name, box] = await Promise.all([
      cal.locator('.cal-head.now').boundingBox(),
      cal.locator('.cal-head.cal-name').boundingBox(),
      cal.locator('.cal-scroll').boundingBox(),
    ]);
    // Yesterday is whole too, unless the week starts today.
    if (new Date(`${today}T00:00:00Z`).getUTCDay() !== 1)
      expect(head!.x - head!.width).toBeGreaterThanOrEqual(name!.x + name!.width - 1);
    expect(head!.x).toBeGreaterThanOrEqual(name!.x + name!.width - 1);
    expect(head!.x + head!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
    await page.screenshot({ path: `${SHOTS}/week-${theme}.png` });
    await cal.getByTestId('span-month').click();
    await expect(cal.locator('.cal-block.small').first()).toContainText('8.3');
    await page.screenshot({ path: `${SHOTS}/month-${theme}.png` });
    // The page itself never scrolls sideways; the calendar does.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    expect(calls.filter((c) => c.path === '/me/habits').map((c) => c.body)).toEqual([
      { key: 'shifts.span', value: 'week' },
      { key: 'shifts.span', value: 'month' },
    ]);
  });

for (const size of [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
])
  test(`an admin decides a correction and edits punches (${size.width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { role: 'admin' });
    const calls = await mockShifts(page);
    await page.setViewportSize(size);
    await page.goto('/app/shifts');
    const waiting = page.getByTestId('correction');
    await expect(waiting).toContainText('Bekzod');
    await expect(waiting).toContainText('no punch → 09:00–18:00');
    if (size.width === 390) await page.screenshot({ path: `${SHOTS}/corrections.png` });
    await waiting.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('corrections')).toHaveCount(0);

    // Tapping a day opens it in the editor.
    await page.locator('.cal-block').first().click();
    const editor = page.getByTestId('punch-editor');
    const rows = editor.getByTestId('punch-row');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(2)).toContainText('Resume');
    await expect(rows.nth(3)).toContainText('Added by an admin');
    await rows.nth(0).locator('input').fill(`${today}T08:45`);
    // Another person while a time is not saved: asks first.
    await editor.getByLabel('Person').selectOption('u-bek');
    await expect(page.getByTestId('confirm-dialog')).toContainText('not saved yet');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await rows.nth(0).getByRole('button', { name: 'Save' }).click();
    await expect(editor).toContainText('Punch corrected.');
    if (size.width === 390) {
      await editor.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: `${SHOTS}/editor.png` });
    }
    // Only a punch an admin added can be taken back.
    await expect(editor.getByTestId('delete-punch')).toHaveCount(1);
    await editor.getByTestId('delete-punch').click();
    await page.getByTestId('confirm-yes').click();
    await expect(editor).toContainText('Punch deleted.');
    await editor.getByLabel('Punch type').selectOption('pause');
    await editor.getByLabel('Punch time').fill(`${today}T00:10`);
    await editor.getByRole('button', { name: 'Add' }).click();
    await expect(editor).toContainText('Punch added.');
    expect(calls.map((c) => [c.method, c.path])).toEqual([
      ['POST', '/punch-change-requests/r1/decision'],
      ['PATCH', '/punch/u-mal0a'],
      ['DELETE', '/punch/u-mal0d'],
      ['POST', '/punch-events'],
    ]);
    expect(calls[1]!.body).toEqual({ occurredAt: at(today, '08:45') });
    expect(calls[3]!.body).toEqual({
      employeeId: 'u-mal',
      eventType: 'pause',
      occurredAt: at(today, '00:10'),
    });
  });

test('a Manager reads the team calendar and cannot edit it', async ({ page }) => {
  await mockStore(page, { role: 'manager' });
  await mockShifts(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/shifts');
  await expect(page.getByTestId('shift-calendar')).toContainText('Bekzod');
  await expect(page.locator('button.cal-block, button.cal-empty')).toHaveCount(0);
  await expect(page.getByTestId('punch-editor')).toHaveCount(0);
  await expect(page.getByTestId('corrections')).toHaveCount(0);
  await expect(page.getByTestId('ask-correction')).toBeVisible();
});

test('staff ask for a correction from Today', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  await mockStore(page, { role: 'employee' });
  const calls = await mockShifts(page, 'u-mal');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app');
  await expect(page.getByTestId('away-notice')).toContainText('18:00');
  await page.getByRole('link', { name: 'Forgot to end shift?' }).click();
  const ask = page.getByTestId('ask-correction');
  // The day's own times, to change.
  await expect(ask.getByLabel('Start')).toHaveValue('09:00');
  await expect(ask.getByLabel('End')).toHaveValue('18:00');
  await expect(ask.getByRole('button', { name: 'Send' })).toBeDisabled();
  await ask.getByLabel('End').fill('17:30');
  await ask.getByLabel('Reason').fill('I left at 17:30.');
  await ask.getByRole('button', { name: 'Send' }).click();
  await expect(ask).toContainText('Sent to your admin.');
  await expect(ask.getByTestId('my-correction')).toContainText('09:00–17:30');
  await ask.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: `${SHOTS}/ask.png` });
  expect(calls).toEqual([
    {
      method: 'POST',
      path: '/punch-change-requests',
      body: {
        shiftDate: today,
        requestedStart: at(today, '09:00'),
        requestedEnd: at(today, '17:30'),
        reason: 'I left at 17:30.',
      },
    },
  ]);
});
