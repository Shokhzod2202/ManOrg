import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { mockStore, seoulDay, THEMES } from './mock-api';

/**
 * Decided 2026-12-26 (owner): staff start, pause, resume and end their shift on Today and on
 * My shift, with the Bakery app's punch card.
 */
const SHOTS = resolve(
  process.env.SHOTS_DIR ?? resolve(process.cwd(), '../../docs/store-shift-card'),
);

type Status = 'off' | 'working' | 'paused';
const ACTIONS = {
  off: ['start'],
  working: ['pause', 'end'],
  paused: ['resume', 'end'],
} as const;

async function mockPunch(
  page: Page,
  { needsLocation = false, first = 'off' as Status, tooFar = false } = {},
) {
  let status: Status = first;
  const sent: { action: string; location?: unknown }[] = [];
  const card = () => ({
    serverTime: `${seoulDay()}T05:05:00.000Z`,
    status,
    needsLocation,
    startNeedsLocation: needsLocation,
    startRadiusM: 100,
    allowedActions: ACTIONS[status],
    current:
      status === 'off' ? null : { startedAt: `${seoulDay()}T00:02:00.000Z`, workedMinutes: 220 },
    todayPlan: {
      startDate: seoulDay(),
      endDate: seoulDay(),
      startTime: '09:00',
      endTime: '18:00',
    },
  });
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    const json = (body: unknown, code = 200) =>
      route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/punch/card') return json(card());
    if (path === '/punch') {
      const body = route.request().postDataJSON() as { action: string; location?: unknown };
      sent.push(body);
      if (tooFar && body.action === 'start')
        return json(
          {
            error: {
              code: 'TOO_FAR_FROM_BAKERY',
              message: 'You are about 1112 m from the bakery.',
              fields: { distanceM: ['1112'], radiusM: ['100'] },
            },
          },
          422,
        );
      status = body.action === 'pause' ? 'paused' : body.action === 'end' ? 'off' : 'working';
      return json(card(), 201);
    }
    if (path === '/dashboard/home') return json({ tasks: [] });
    if (path === '/work-hours')
      return json({ month: seoulDay().slice(0, 7), people: [], totals: { minutes: 0 } });
    return route.fallback();
  });
  return sent;
}

/** A tap on the button reaches it: nothing, the tab bar included, is on top. */
async function expectTappable(button: Locator) {
  await expect(button).toBeVisible();
  expect(
    await button.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!top && (top === el || el.contains(top));
    }),
  ).toBe(true);
}

for (const theme of THEMES)
  for (const size of [
    { width: 360, height: 640 },
    { width: 390, height: 844 },
  ])
    test(`staff start, pause, resume and end on Today (${theme}, ${size.width})`, async ({
      page,
    }) => {
      mkdirSync(SHOTS, { recursive: true });
      await mockStore(page, { theme, role: 'employee' });
      const sent = await mockPunch(page);
      await page.setViewportSize(size);
      await page.goto('/app');
      const card = page.getByTestId('punch-card');
      await expect(card.getByRole('heading', { name: 'My shift' })).toBeVisible();
      await expect(card).toContainText('Planned 09:00–18:00');
      await expectTappable(card.getByTestId('punch-start'));
      await card.getByTestId('punch-start').click();
      await expect(card.getByTestId('punch-status')).toHaveText('Working');
      await expect(card).toContainText('Shift started');
      await expect(card).toContainText('3 h 40 min');
      await expectTappable(card.getByTestId('punch-pause'));
      await expectTappable(card.getByTestId('punch-end'));
      if (size.width === 390) await page.screenshot({ path: `${SHOTS}/today-${theme}.png` });
      await card.getByTestId('punch-pause').click();
      await expect(card.getByTestId('punch-status')).toHaveText('Paused');
      await card.getByTestId('punch-resume').click();
      await expect(card.getByTestId('punch-status')).toHaveText('Working');
      // End asks first; Cancel changes nothing.
      await card.getByTestId('punch-end').click();
      const ask = page.getByTestId('confirm-dialog');
      await expect(ask).toContainText('End your shift now?');
      await ask.getByRole('button', { name: 'Cancel' }).click();
      await expect(card.getByTestId('punch-status')).toHaveText('Working');
      await card.getByTestId('punch-end').click();
      await expectTappable(ask.getByTestId('confirm-yes'));
      await ask.getByTestId('confirm-yes').click();
      await expect(card.getByTestId('punch-status')).toHaveText('Not on shift');
      expect(sent.map((x) => x.action)).toEqual(['start', 'pause', 'resume', 'end']);
    });

test('My shift has the same card, paused', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  await mockStore(page, { role: 'employee' });
  await mockPunch(page, { first: 'paused' });
  await page.goto('/app/shifts');
  const card = page.getByTestId('punch-card');
  await expect(card.getByRole('heading', { name: 'Punch card' })).toBeVisible();
  await expectTappable(card.getByTestId('punch-resume'));
  await page.screenshot({ path: `${SHOTS}/my-shift.png` });
});

test('too far from the store: says the distance and stays off shift', async ({ page, context }) => {
  mkdirSync(SHOTS, { recursive: true });
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 37.45, longitude: 126.7 });
  await mockStore(page, { role: 'employee' });
  const sent = await mockPunch(page, { needsLocation: true, tooFar: true });
  await page.goto('/app');
  const card = page.getByTestId('punch-card');
  await expect(card).toContainText('Start shift works within 100 m of your workplace.');
  await card.getByTestId('punch-start').click();
  await expect(card).toContainText('about 1.1 km away');
  await expect(card.getByTestId('punch-status')).toHaveText('Not on shift');
  expect(sent[0]!.location).toBeTruthy();
  await page.screenshot({ path: `${SHOTS}/too-far.png` });
});

test('location refused: Start explains and sends nothing', async ({ page }) => {
  await mockStore(page, { role: 'employee' });
  // This browser refuses the location.
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, fail) =>
      fail?.({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
  });
  const sent = await mockPunch(page, { needsLocation: true });
  await page.goto('/app');
  const card = page.getByTestId('punch-card');
  await card.getByTestId('punch-start').click();
  await expect(page.getByTestId('location-off')).toBeVisible();
  await expect(card).toContainText('Allow this app to use your location');
  expect(sent).toEqual([]);
});

test('a shift can be ended without a location', async ({ page }) => {
  await mockStore(page, { role: 'employee' });
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, fail) =>
      fail?.({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError);
  });
  const sent = await mockPunch(page, { needsLocation: true, first: 'working' });
  await page.goto('/app');
  await page.getByTestId('punch-end').click();
  await page.getByTestId('confirm-yes').click();
  await expect(page.getByTestId('punch-status')).toHaveText('Not on shift');
  expect(sent).toEqual([{ action: 'end' }]);
});
