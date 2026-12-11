'use client';
import { useEffect, useState } from 'react';
import { INSTALL_EVENT } from './install-script';

export { INSTALL_EVENT };

/**
 * Decided 2026-12-11 (owner): clients can put the app on their home screen with one button.
 *
 * - Chrome, Edge and Samsung Internet (Android, desktop) give the page a `beforeinstallprompt`
 *   event; the button calls its prompt(), which is the browser's own Install question.
 * - Apple gives a website no such event on iPhone or iPad (Safari, or Chrome, Edge and Firefox
 *   there, which all use Safari's engine), so the button opens the steps instead: Share, then Add
 *   to Home Screen.
 * - A browser built into another app (Telegram, KakaoTalk, Instagram, LINE, Facebook) is never
 *   offered Install: on Android its home-screen icon would keep opening inside that app, and on
 *   iPhone it cannot add one at all. The button opens the page in Chrome (Android, an intent:
 *   link) or Safari (iPhone, an x-safari-https: link) instead, with a Copy link fallback. Inside
 *   Telegram a pop-up offers that once, with Continue here (TelegramHandoff); nothing is forced.
 * - Once the app runs from the home screen (display-mode standalone) nothing is shown.
 *
 * The event can fire before React starts, so the root layout's head script (installHeadScript)
 * keeps it on `window.__haydarInstall` and announces it with INSTALL_EVENT.
 */

/** The browser's install event (Chromium only; not in TypeScript's DOM types). */
export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

/** What Telegram puts in its built-in browser and Mini Apps (see Telegram's Mini App docs). */
interface TelegramBridge {
  postEvent?: (eventType: string, eventData: string) => void;
}

declare global {
  interface Window {
    __haydarInstall?: InstallPromptEvent | null;
    __haydarInstalled?: boolean;
    TelegramWebviewProxy?: TelegramBridge;
    Telegram?: { WebApp?: { initData?: string; openLink?: (url: string, o?: object) => void } };
  }
  interface Navigator {
    standalone?: boolean;
  }
}

/**
 * What the Install button can do in this browser:
 * - installed: the app is already running from the home screen; show nothing.
 * - prompt: the browser's own Install question is ready.
 * - ios: iPhone or iPad; show Share → Add to Home Screen.
 * - ios-inapp / inapp: a browser inside another app (iPhone / elsewhere); open Safari or Chrome.
 * - mac-safari: Safari on a Mac; File → Add to Dock.
 * - manual: any other browser; its menu's Install app or Add to Home screen.
 */
export type InstallWay =
  | 'installed'
  | 'prompt'
  | 'ios'
  | 'ios-inapp'
  | 'inapp'
  | 'mac-safari'
  | 'manual';

export interface InstallEnv {
  userAgent: string;
  /** navigator.maxTouchPoints: an iPad asking for the desktop site says "Macintosh" but has touch. */
  touchPoints: number;
  standalone: boolean;
  hasPrompt: boolean;
  /** Telegram's built-in browser or a Mini App, from the signs other than the user agent. */
  telegram: TelegramWhere;
}

/** Where in Telegram the page runs: a Mini App, its built-in browser, or not in Telegram. */
export type TelegramWhere = 'miniapp' | 'browser' | null;

export interface TelegramSigns {
  hash: string;
  referrer: string;
  /** window.Telegram.WebApp.initData, set when Telegram's Mini App script is loaded. */
  initData: string;
  /** window.TelegramWebviewProxy, which Telegram puts in its Android web views. */
  proxy: boolean;
}

/**
 * Telegram's built-in browser, told apart from the user agent where it can be: a Mini App gets
 * tgWebApp… in the address hash; Telegram's Android web views carry TelegramWebviewProxy; a Chrome
 * tab opened by Telegram gets the referrer android-app://org.telegram… .
 */
export function telegramWhere(s: TelegramSigns): TelegramWhere {
  if (s.hash.includes('tgWebApp') || s.initData) return 'miniapp';
  if (s.proxy || /^android-app:\/\/org\.telegram/.test(s.referrer)) return 'browser';
  return null;
}

/** Apps whose built-in browser cannot install a web app. */
const IN_APP_NAMES = [
  'KAKAOTALK',
  'Instagram',
  'FBAN',
  'FBAV',
  'FB_IAB',
  'Line/',
  'Telegram',
  'NAVER\\(inapp',
  'DaumApps',
  'Snapchat',
  'TikTok',
  'musical_ly',
];
const IN_APP = new RegExp(IN_APP_NAMES.join('|'), 'i');

export function isIos(env: Pick<InstallEnv, 'userAgent' | 'touchPoints'>): boolean {
  return (
    /iPhone|iPad|iPod/.test(env.userAgent) ||
    (/Macintosh/.test(env.userAgent) && env.touchPoints > 1)
  );
}

/** The way to install in this browser (see InstallWay). Pure, so it is tested without a browser. */
export function installWay(env: InstallEnv): InstallWay {
  if (env.standalone) return 'installed';
  const ua = env.userAgent;
  if (isIos(env)) {
    // Safari and the other iOS browsers say "Safari/" in their name; an app's own web view does not.
    return env.telegram || IN_APP.test(ua) || !/Safari\//.test(ua) ? 'ios-inapp' : 'ios';
  }
  if (env.telegram || (/Android/.test(ua) && (IN_APP.test(ua) || /; wv\)/.test(ua))))
    return 'inapp';
  if (env.hasPrompt) return 'prompt';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|Firefox/.test(ua))
    return 'mac-safari';
  return 'manual';
}

/**
 * Whether the home-screen banner offers it. Only where the next step is clear: the browser's own
 * question, or the iPhone steps. Elsewhere (Firefox, Safari on a Mac, or Chrome when the app is
 * already installed and so sends no event) the banner could point at an app the client already has,
 * so only Settings offers it.
 */
export function bannerWay(way: InstallWay | null): boolean {
  return way === 'prompt' || way === 'ios' || way === 'ios-inapp' || way === 'inapp';
}

function readTelegram(): TelegramWhere {
  return telegramWhere({
    hash: window.location.hash,
    referrer: document.referrer,
    initData: window.Telegram?.WebApp?.initData ?? '',
    proxy: !!window.TelegramWebviewProxy,
  });
}

function readEnv(): InstallEnv {
  // Inside the Haydar Store phone app (apps/market-mobile) the page is already in an app.
  const standalone =
    window.__haydarInstalled === true ||
    !!window.ReactNativeWebView ||
    !!window.HaydarNative ||
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.matchMedia?.('(display-mode: fullscreen)').matches === true ||
    navigator.standalone === true;
  return {
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints ?? 0,
    standalone,
    hasPrompt: !!window.__haydarInstall,
    telegram: readTelegram(),
  };
}

/**
 * The link that opens this page in Chrome on Android, from inside another app. When Chrome is
 * missing, Android opens the fallback address instead, which is the same page here.
 */
export function chromeIntent(href: string): string {
  const u = new URL(href);
  u.hash = '';
  const scheme = u.protocol.replace(':', '');
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(u.toString())};end`;
}

/** The link that opens this page in Safari from inside another app (iOS 17 and later). */
export function safariLink(href: string): string {
  const u = new URL(href);
  u.hash = '';
  return `x-safari-${u.toString()}`;
}

/** How Telegram's iPhone app takes a Mini App's events. */
interface IosBridge {
  webkit?: {
    messageHandlers?: {
      performAction?: { postMessage: (m: string) => void };
    };
  };
}

/** Asks Telegram to open a link outside itself, from a Mini App (its web_app_open_link event). */
function telegramOpenLink(url: string, browser?: string): boolean {
  const data = JSON.stringify(browser ? { url, try_browser: browser } : { url });
  const app = window.Telegram?.WebApp;
  try {
    if (app?.openLink) {
      app.openLink(url, browser ? { try_browser: browser } : undefined);
      return true;
    }
    if (window.TelegramWebviewProxy?.postEvent) {
      window.TelegramWebviewProxy.postEvent('web_app_open_link', data);
      return true;
    }
    const ios = (window as unknown as IosBridge).webkit?.messageHandlers?.performAction;
    if (ios) {
      ios.postMessage(JSON.stringify({ eventType: 'web_app_open_link', eventData: data }));
      return true;
    }
  } catch {
    // Not a Mini App after all: the link below is tried.
  }
  return false;
}

/**
 * Opens this page in the phone's real browser: Chrome on Android, Safari on iPhone. Whether it
 * worked cannot be read back, so the caller shows Copy link as well.
 */
export function openInBrowser(): void {
  const href = window.location.href;
  const ua = navigator.userAgent;
  const ios = isIos({ userAgent: ua, touchPoints: navigator.maxTouchPoints ?? 0 });
  const android = /Android/.test(ua);
  if (readTelegram() === 'miniapp') {
    const clean = new URL(href);
    clean.hash = '';
    if (telegramOpenLink(clean.toString(), android ? 'chrome' : undefined)) return;
  }
  if (android) window.location.href = chromeIntent(href);
  else if (ios) window.location.href = safariLink(href);
  else window.open(href, '_blank', 'noopener');
}

/** Telegram's built-in browser or Mini App, from its signs or its name in the user agent. */
export function inTelegram(): TelegramWhere {
  return readTelegram() ?? (/Telegram/i.test(navigator.userAgent) ? 'browser' : null);
}

export interface InstallState {
  /** null until read in the browser (the first render matches the server's). */
  way: InstallWay | null;
  /** Shows the browser's Install question; true when the client said yes. */
  prompt: () => Promise<boolean>;
}

export function useInstall(): InstallState {
  const [env, setEnv] = useState<InstallEnv | null>(null);
  useEffect(() => {
    const update = () => setEnv(readEnv());
    update();
    window.addEventListener(INSTALL_EVENT, update);
    const mq = window.matchMedia?.('(display-mode: standalone)');
    mq?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener(INSTALL_EVENT, update);
      mq?.removeEventListener?.('change', update);
    };
  }, []);
  return {
    way: env ? installWay(env) : null,
    prompt: async () => {
      const e = window.__haydarInstall;
      if (!e) return false;
      // A prompt can be shown once; the browser sends a new event if it may ask again.
      window.__haydarInstall = null;
      try {
        await e.prompt();
        const choice = await e.userChoice;
        return choice.outcome === 'accepted';
      } catch {
        return false;
      } finally {
        window.dispatchEvent(new Event(INSTALL_EVENT));
      }
    },
  };
}

const DAY = 24 * 60 * 60 * 1000;
const HIDE_KEY = 'haydar-client:install-hide';
const HANDOFF_KEY = 'haydar-client:telegram-handoff-hide';
/** "Not now" on the bar keeps it away on this device for two weeks; Settings still has it. */
export const HIDE_DAYS = 14;
/** "Continue here" in Telegram keeps the pop-up and the bar away for three days. */
export const HANDOFF_DAYS = 3;

function hiddenUntil(key: string, now: number): boolean {
  try {
    return Number(window.localStorage.getItem(key) ?? 0) > now;
  } catch {
    return false;
  }
}

function hideFor(key: string, days: number, now: number): void {
  try {
    window.localStorage.setItem(key, String(now + days * DAY));
  } catch {
    // Storage blocked: it shows again next time.
  }
}

export const bannerHidden = (now = Date.now()): boolean => hiddenUntil(HIDE_KEY, now);

export function hideBanner(now = Date.now()): void {
  hideFor(HIDE_KEY, HIDE_DAYS, now);
}

export const handoffHidden = (now = Date.now()): boolean => hiddenUntil(HANDOFF_KEY, now);

/** "Continue here": no pop-up and no bar for three days; Settings still offers it. */
export function hideHandoff(now = Date.now()): void {
  hideFor(HANDOFF_KEY, HANDOFF_DAYS, now);
  if (!hiddenUntil(HIDE_KEY, now)) hideFor(HIDE_KEY, HANDOFF_DAYS, now);
  window.dispatchEvent(new Event(INSTALL_EVENT));
}
