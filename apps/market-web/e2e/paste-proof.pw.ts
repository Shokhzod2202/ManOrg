import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore } from './mock-api';

/**
 * Owner, 2027-01-01: a copied picture or screenshot is pasted as the proof of a payment, with the
 * Paste button or Ctrl+V, and is sent like a chosen file.
 */
const SHOTS = resolve(process.cwd(), '../../docs/paste-proof');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function open(page: Page) {
  const sent: string[] = [];
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/payments' && req.method() === 'POST') {
      sent.push(req.postDataBuffer()?.toString('latin1') ?? '');
      return json(route, { id: 'pay-1' }, 201);
    }
    if (path === '/payments') return json(route, { items: [] });
    if (path === '/market/suppliers')
      return json(route, {
        items: [{ status: 'approved', organization: { id: 's-1', name: 'Example Foods' } }],
      });
    if (path === '/finance/summary')
      return json(route, { contractors: [], totals: { outstanding: 250000, pendingPayments: 0 } });
    return route.fallback();
  });
  await page.goto('/app/payments');
  await page.getByRole('button', { name: 'Send a payment' }).click();
  await expect(page.getByTestId('send-payment')).toBeVisible();
  return sent;
}

/** A receipt-like picture, on the clipboard or in a Ctrl+V. */
const draw = async () => {
  const c = document.createElement('canvas');
  c.width = 360;
  c.height = 420;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 360, 420);
  g.fillStyle = '#101828';
  g.font = '600 26px sans-serif';
  g.fillText('Transfer complete', 60, 90);
  g.fillText('₩250,000', 110, 170);
  g.fillStyle = '#5d6b82';
  g.font = '18px sans-serif';
  g.fillText('To Example Foods', 100, 230);
  return new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/png'));
};

for (const [w, h] of [
  [360, 640],
  [390, 844],
] as const)
  test(`a copied screenshot is pasted and sent, ${w}x${h}`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: w, height: h });
    await mockStore(page);
    const sent = await open(page);
    await page.evaluate(
      `(${draw.toString()})().then((b) => navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]))`,
    );
    await page.getByTestId('proof-paste').click();
    await expect(page.getByTestId('proof-picture')).toBeVisible();
    await page.getByLabel('Amount (₩)').fill('250000');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    mkdirSync(SHOTS, { recursive: true });
    await page.getByTestId('send-payment').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/send-payment-${w}.png`, fullPage: true });
    await page.getByTestId('send-payment').getByRole('button', { name: 'Send payment' }).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toContain('filename="pasted-1.png"');
    expect(sent[0]).toContain('PNG');
  });

test('Ctrl+V works, text is left alone, and an empty clipboard says so', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockStore(page);
  await open(page);
  await page.evaluate(() => navigator.clipboard.writeText('hello'));
  await page.getByTestId('proof-paste').click();
  await expect(page.getByText('No picture to paste.')).toBeVisible();
  await page.getByLabel('Note (optional)').click();
  await page.keyboard.press('Control+V');
  await expect(page.getByLabel('Note (optional)')).toHaveValue('hello');
  await expect(page.getByTestId('proof-picture')).toHaveCount(0);
  await page.evaluate(
    `(${draw.toString()})().then((b) => navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]))`,
  );
  await page.keyboard.press('Control+V');
  await expect(page.getByTestId('proof-picture')).toBeVisible();
  expect(
    await page.getByTestId('proof-file').evaluate((e: HTMLInputElement) => e.files?.[0]?.name),
  ).toBe('pasted-1.png');
  // A file chosen afterwards takes its place.
  await page
    .getByTestId('proof-file')
    .setInputFiles({ name: 'r.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
  await expect(page.getByTestId('proof-picture')).toHaveCount(0);
});
