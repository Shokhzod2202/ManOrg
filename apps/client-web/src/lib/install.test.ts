import { describe, expect, it } from 'vitest';
import {
  bannerWay,
  chromeIntent,
  installWay,
  safariLink,
  telegramWhere,
  type InstallEnv,
} from './install';
import { installHeadScript } from './install-script';

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1',
  iphoneKakao:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 25.6.0',
  iphoneWebView:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  ipadDesktop:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36',
  androidKakao:
    'Mozilla/5.0 (Linux; Android 14; SM-S921N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36 KAKAOTALK/25060000',
  androidTelegram:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.0.0 Mobile Safari/537.36 Telegram-Android/11.14.1',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0',
  macChrome:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
};

const env = (userAgent: string, over: Partial<InstallEnv> = {}): InstallEnv => ({
  userAgent,
  touchPoints: 0,
  standalone: false,
  hasPrompt: false,
  telegram: null,
  ...over,
});

describe('install button (decided 2026-12-11)', () => {
  it('shows nothing once the app runs from the home screen', () => {
    expect(installWay(env(UA.iphoneSafari, { standalone: true, touchPoints: 5 }))).toBe(
      'installed',
    );
    expect(installWay(env(UA.androidChrome, { standalone: true, hasPrompt: true }))).toBe(
      'installed',
    );
  });

  it('uses the browser’s own Install question where there is one', () => {
    expect(installWay(env(UA.androidChrome, { hasPrompt: true }))).toBe('prompt');
    expect(installWay(env(UA.macChrome, { hasPrompt: true }))).toBe('prompt');
  });

  it('shows the Share → Add to Home Screen steps on iPhone and iPad', () => {
    expect(installWay(env(UA.iphoneSafari, { touchPoints: 5 }))).toBe('ios');
    expect(installWay(env(UA.iphoneChrome, { touchPoints: 5 }))).toBe('ios');
    // An iPad asking for the desktop site says Macintosh, but has touch.
    expect(installWay(env(UA.ipadDesktop, { touchPoints: 5 }))).toBe('ios');
    expect(installWay(env(UA.ipadDesktop))).toBe('mac-safari');
  });

  it('sends a browser inside another app to Safari or Chrome first', () => {
    expect(installWay(env(UA.iphoneKakao, { touchPoints: 5 }))).toBe('ios-inapp');
    expect(installWay(env(UA.iphoneWebView, { touchPoints: 5 }))).toBe('ios-inapp');
    expect(installWay(env(UA.androidKakao))).toBe('inapp');
    expect(installWay(env(UA.androidTelegram, { hasPrompt: true }))).toBe('inapp');
  });

  it('never offers Install inside Telegram, even when its browser could ask (owner, 2026-12-11)', () => {
    // A Chrome tab that Telegram opened looks like Chrome; Telegram is known from the referrer.
    expect(installWay(env(UA.androidChrome, { hasPrompt: true, telegram: 'browser' }))).toBe(
      'inapp',
    );
    expect(installWay(env(UA.iphoneSafari, { touchPoints: 5, telegram: 'miniapp' }))).toBe(
      'ios-inapp',
    );
    expect(installWay(env(UA.macChrome, { hasPrompt: true, telegram: 'miniapp' }))).toBe('inapp');
  });

  it('tells Telegram apart from its signs', () => {
    const none = { hash: '', referrer: '', initData: '', proxy: false };
    expect(telegramWhere(none)).toBeNull();
    expect(telegramWhere({ ...none, hash: '#tgWebAppData=abc&tgWebAppVersion=8.0' })).toBe(
      'miniapp',
    );
    expect(telegramWhere({ ...none, initData: 'query_id=1' })).toBe('miniapp');
    expect(telegramWhere({ ...none, proxy: true })).toBe('browser');
    expect(telegramWhere({ ...none, referrer: 'android-app://org.telegram.messenger/' })).toBe(
      'browser',
    );
    expect(telegramWhere({ ...none, referrer: 'https://t.me/' })).toBeNull();
  });

  it('builds the Open in Chrome and Open in Safari links for the same page', () => {
    const href = 'https://haydar.store/client/join/abc/tok?src=qr#x';
    expect(chromeIntent(href)).toBe(
      'intent://haydar.store/client/join/abc/tok?src=qr#Intent;scheme=https;package=com.android.chrome;' +
        `S.browser_fallback_url=${encodeURIComponent('https://haydar.store/client/join/abc/tok?src=qr')};end`,
    );
    expect(safariLink(href)).toBe('x-safari-https://haydar.store/client/join/abc/tok?src=qr');
  });

  it('falls back to the browser menu elsewhere, and keeps that out of the banner', () => {
    expect(installWay(env(UA.androidFirefox))).toBe('manual');
    // Chrome sends no event when the app is already installed: no banner pointing at it again.
    expect(installWay(env(UA.androidChrome))).toBe('manual');
    expect(bannerWay('manual')).toBe(false);
    expect(bannerWay('mac-safari')).toBe(false);
    expect(bannerWay('installed')).toBe(false);
    expect(bannerWay(null)).toBe(false);
    for (const w of ['prompt', 'ios', 'ios-inapp', 'inapp'] as const)
      expect(bannerWay(w)).toBe(true);
  });

  it('registers the service worker under the base path', () => {
    const s = installHeadScript('/client');
    expect(s).toContain('"/client/sw.js"');
    expect(s).toContain('{scope:"/client/"}');
    expect(s).toContain('beforeinstallprompt');
    expect(installHeadScript('')).toContain('"/sw.js"');
  });
});
