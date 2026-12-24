import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-24 (owner): the auto-confirm levels say their name share, amount band and time.
 */
const DIR = join(__dirname, '../../../docs/transfer-match-levels');
mkdirSync(DIR, { recursive: true });

for (const theme of THEMES) {
  test(`auto-confirm levels explain name, amount and time (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockStore(page, { theme });
    await page.goto('/app/checkout?tab=setup&sub=account');
    const card = page.getByTestId('bank-sms');
    await card.scrollIntoViewIfNeeded();
    const hint = page.getByTestId('bank-sms-level-hint');
    await expect(hint).toContainText('30% of the name');
    await expect(hint).toContainText('2 minutes');
    await page.getByTestId('bank-sms-level').selectOption('low');
    await expect(hint).toContainText('the name is not needed');
    await expect(hint).toContainText('5 minutes');
    await page.getByTestId('bank-sms-level').selectOption('high');
    await expect(hint).toContainText('the exact amount');
    await expect(hint).toContainText('1 minute');
    await page
      .getByTestId('bank-sms-level')
      .evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: join(DIR, `levels-${theme}.png`) });
  });
}
