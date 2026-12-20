import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-18 (owner): the transfer speaker page thanks each customer aloud in their own
 * app language when their bank transfer is received, reads notices in between, and can turn on
 * auto start. The browser's voice engine is replaced by a recorder here.
 */
const DOCS = join(process.cwd(), '..', '..', 'docs', 'transfer-speaker');
mkdirSync(DOCS, { recursive: true });

const EDGE = [
  { name: 'Microsoft Ava Online (Natural) - English (United States)', lang: 'en-US' },
  { name: 'Microsoft SunHi Online (Natural) - Korean (Korea)', lang: 'ko-KR' },
  { name: 'Microsoft Madina Online (Natural) - Uzbek (Uzbekistan)', lang: 'uz-UZ' },
  { name: 'Microsoft Svetlana Online (Natural) - Russian (Russia)', lang: 'ru-RU' },
];
const CHROME = [
  { name: 'Google US English', lang: 'en-US' },
  { name: 'Google 한국의', lang: 'ko-KR' },
  { name: 'Google русский', lang: 'ru-RU' },
];

/** A stand-in speech engine: records what is said and by which voice. */
async function fakeVoices(page: Page, voices: typeof EDGE, refuseFirst = false) {
  await page.addInitScript(
    ([list, refuse]) => {
      const w = window as unknown as Record<string, unknown>;
      const said: { text: string; voice: string | null }[] = [];
      w.__said = said;
      let refusing = refuse as boolean;
      class Utterance {
        text: string;
        voice: { name: string } | null = null;
        lang = '';
        rate = 1;
        pitch = 1;
        volume = 1;
        onstart: (() => void) | null = null;
        onend: (() => void) | null = null;
        onerror: ((e: { error: string }) => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      }
      w.SpeechSynthesisUtterance = Utterance;
      const synth = {
        getVoices: () => list,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        cancel: () => undefined,
        speak(u: Utterance) {
          setTimeout(() => {
            if (refusing) {
              u.onerror?.({ error: 'not-allowed' });
              return;
            }
            if (u.text.trim()) said.push({ text: u.text, voice: u.voice?.name ?? null });
            u.onstart?.();
            u.onend?.();
          }, 20);
        },
      };
      Object.defineProperty(window, 'speechSynthesis', { value: synth });
      w.__allow = () => {
        refusing = false;
      };
    },
    [voices, refuseFirst] as const,
  );
}

const PAGE = {
  store: 'SHOHONA HALAL MART',
  notices: [{ text: '매일 아침 9시에 갓 구운 빵이 나옵니다.', locale: 'ko' }],
  noticeMinutes: 15,
  version: 2,
  now: new Date().toISOString(),
};

async function open(page: Page, transfers: unknown[] = [], theme = 'modern') {
  await page.addInitScript((th) => {
    try {
      window.localStorage.setItem('haydar.store.theme', th);
    } catch {
      // ignore
    }
  }, theme);
  let sent = false;
  const puts: unknown[] = [];
  await page.route('**/api/v1/public/speaker/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      puts.push(body);
      return json({ notices: body.notices, noticeMinutes: body.noticeMinutes, version: 3 });
    }
    if (url.pathname.endsWith('/transfers')) {
      const out = sent ? [] : transfers;
      sent = true;
      return json({ ...PAGE, transfers: out, now: new Date().toISOString() });
    }
    return json(PAGE);
  });
  await page.goto('/speaker/tok-e2e');
  await expect(page.getByTestId('transfer-speaker')).toBeVisible();
  return puts;
}
const said = (page: Page) =>
  page.evaluate(() => (window as unknown as { __said: { text: string; voice: string }[] }).__said);

test.use({ viewport: { width: 1280, height: 900 } });

test('thanks an Uzbek customer in Uzbek with the native voice, once', async ({ page }) => {
  await fakeVoices(page, EDGE);
  await open(page, [
    { id: 't1', firstName: 'Aziz', locale: 'uz', amount: 12000, at: new Date().toISOString() },
    { id: 't2', firstName: '민수', locale: 'ko', amount: 8500, at: new Date().toISOString() },
  ]);
  await expect(page.getByTestId('speaker-status')).toHaveText('Listening for bank transfers');
  await expect.poll(async () => (await said(page)).length).toBe(2);
  const s = await said(page);
  expect(s).toContainEqual({
    text: "Rahmat, Aziz, 12000 vonlik to'lovingiz uchun. O'tkazmangiz qabul qilindi.",
    voice: 'Microsoft Madina Online (Natural) - Uzbek (Uzbekistan)',
  });
  expect(s).toContainEqual({
    text: '민수님, 8500원 결제 감사합니다. 이체가 확인되었습니다.',
    voice: 'Microsoft SunHi Online (Natural) - Korean (Korea)',
  });
  await expect(page.getByTestId('speaker-log')).toContainText('Rahmat, Aziz');
  await expect(page.getByTestId('speaker-uz-missing')).toHaveCount(0);
  await page.screenshot({ path: join(DOCS, 'desktop-modern.png'), fullPage: true });
});

test('without an Uzbek voice it warns and thanks in English, never broken Uzbek', async ({
  page,
}) => {
  await fakeVoices(page, CHROME);
  await open(page, [
    { id: 't1', firstName: 'Aziz', locale: 'uz', amount: 12000, at: new Date().toISOString() },
  ]);
  await expect(page.getByTestId('speaker-uz-missing')).toBeVisible();
  await expect.poll(async () => (await said(page)).length).toBe(1);
  expect((await said(page))[0]).toEqual({
    text: 'Thank you, Aziz, for your 12000 won payment. Your transfer is received.',
    voice: 'Google US English',
  });
});

test('when the browser wants a tap first, Start turns the voice on and nothing is lost', async ({
  page,
}) => {
  await fakeVoices(page, EDGE, true);
  await open(page, [
    { id: 't1', firstName: 'Olga', locale: 'ru', amount: 3000, at: new Date().toISOString() },
  ]);
  await expect(page.getByTestId('speaker-start')).toBeVisible();
  await expect(page.getByTestId('speaker-status')).toHaveText('Tap Start to turn the voice on.');
  await page.evaluate(() => (window as unknown as { __allow: () => void }).__allow());
  await page.getByTestId('speaker-start').click();
  await expect
    .poll(async () => (await said(page)).map((x) => x.text))
    .toContain('Спасибо, Olga, за оплату 3000 вон. Ваш перевод получен.');
});

test('notices are saved from the page; auto start downloads the Windows file', async ({ page }) => {
  await fakeVoices(page, EDGE);
  const puts = await open(page);
  await page.getByTestId('speaker-add-notice').click();
  const boxes = page.getByTestId('speaker-notices').locator('textarea');
  await boxes.nth(1).fill('Har kuni ertalab soat 9 da yangi non.');
  await page.getByTestId('speaker-notices').locator('select').nth(1).selectOption('uz');
  await page.getByRole('button', { name: 'Save notices' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect(puts[0]).toEqual({
    notices: [
      { text: '매일 아침 9시에 갓 구운 빵이 나옵니다.', locale: 'ko' },
      { text: 'Har kuni ertalab soat 9 da yangi non.', locale: 'uz' },
    ],
    noticeMinutes: 15,
    version: 2,
  });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('speaker-autostart-on').click(),
  ]);
  expect(file.suggestedFilename()).toBe('Haydar Speaker - auto start on.cmd');
  const text = readFileSync((await file.path())!, 'utf8');
  expect(text).toMatch(/set "URL=http:\/\/localhost:\d+\/speaker\/tok-e2e"/);
  expect(text).toContain('--autoplay-policy=no-user-gesture-required');
});

test('a turned-off link says so', async ({ page }) => {
  await page.route('**/api/v1/public/speaker/**', (route) =>
    route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"NOT_FOUND"}' }),
  );
  await page.goto('/speaker/old');
  await expect(page.getByTestId('speaker-missing')).toBeVisible();
});

for (const width of [390, 360]) {
  for (const theme of THEMES) {
    test(`fits at ${width}px in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 360 ? 640 : 844 });
      await fakeVoices(page, EDGE);
      await open(page, [], theme);
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(over).toBeLessThanOrEqual(0);
      await page.screenshot({ path: join(DOCS, `${width}-${theme}.png`), fullPage: true });
    });
  }
}

test('Set up shows the speaker link card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockStore(page);
  await page.route('**/api/v1/checkout/speaker', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        path: '/speaker/tok-e2e',
        notices: [],
        noticeMinutes: 15,
        version: 1,
      }),
    }),
  );
  await page.goto('/app/checkout?tab=setup');
  const card = page.getByTestId('speaker-setup');
  await expect(card).toBeVisible();
  await expect(card.locator('input')).toHaveValue(/\/speaker\/tok-e2e$/);
  await card.scrollIntoViewIfNeeded();
  await card.screenshot({ path: join(DOCS, 'setup-card.png') });
});
