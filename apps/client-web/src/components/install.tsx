'use client';
import { useEffect, useState } from 'react';
import { CopyButton } from './copy';
import { t } from '../lib/i18n';
import {
  bannerHidden,
  bannerWay,
  handoffHidden,
  INSTALL_EVENT,
  hideBanner,
  hideHandoff,
  inTelegram,
  type InstallWay,
  isIos,
  openInBrowser,
  useInstall,
} from '../lib/install';
import { BASE_PATH } from '../lib/base';

/** Safari's Share symbol: a box with an arrow going up. */
function ShareGlyph() {
  return (
    <svg
      className="inst-glyph"
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 3v12M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
    </svg>
  );
}

/** The Add to Home Screen symbol: a rounded square with a plus. */
function AddGlyph() {
  return (
    <svg
      className="inst-glyph"
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden
    >
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}

/** The page's own address, so a client in another app's browser can paste it into Safari or Chrome. */
const pageLink = () => (typeof window === 'undefined' ? '' : window.location.href);

/** The steps for a browser where the page cannot ask to install itself. */
function Steps({ way }: { way: InstallWay }) {
  if (way === 'ios')
    return (
      <ol className="inst-steps">
        <li>
          <span>
            {t('Tap Share')} <ShareGlyph />
          </span>
          <span className="muted small">
            {t(
              'In Safari it is at the bottom, or under ••• . In Chrome it is next to the address.',
            )}
          </span>
        </li>
        <li>
          <span>
            {t('Tap Add to Home Screen')} <AddGlyph />
          </span>
          <span className="muted small">{t('Scroll down the list if you do not see it.')}</span>
        </li>
        <li>
          <span>{t('Tap Add')}</span>
          <span className="muted small">{t('If you see Open as Web App, leave it on.')}</span>
        </li>
        <li>
          <span>{t('Open Haydar from your home screen')}</span>
          <span className="muted small">{t('You may need to sign in once more there.')}</span>
        </li>
      </ol>
    );
  if (way === 'ios-inapp' || way === 'inapp')
    return (
      <div className="stack">
        <span>
          {way === 'ios-inapp'
            ? t(
                'This browser is inside another app, such as Telegram. Open this page in Safari, then add Haydar to your home screen there.',
              )
            : t(
                'This browser is inside another app, such as Telegram. An icon added from here would keep opening inside that app, so open this page in Chrome and install it there.',
              )}
        </span>
        <button type="button" onClick={openInBrowser} data-testid="install-open-browser">
          {way === 'ios-inapp' ? t('Open in Safari') : t('Open in Chrome')}
        </button>
        <span className="muted small">
          {t(
            'Nothing happened? Look for Open in browser in this app’s ••• or ⋮ menu, or copy the link and paste it there.',
          )}
        </span>
        <CopyButton text={pageLink()} label={t('Copy link')} testId="install-copy-link" />
        <span className="muted small">{t('You may need to sign in once more there.')}</span>
      </div>
    );
  if (way === 'mac-safari')
    return (
      <ol className="inst-steps">
        <li>
          <span>{t('In the menu bar, choose File, then Add to Dock')}</span>
        </li>
      </ol>
    );
  return (
    <ol className="inst-steps">
      <li>
        <span>{t('Open your browser’s menu (⋮ or ☰)')}</span>
      </li>
      <li>
        <span>{t('Choose Install app or Add to Home screen')}</span>
        <span className="muted small">
          {t('If Haydar is already on your home screen, open it from there.')}
        </span>
      </li>
    </ol>
  );
}

/** The pop-up with the steps, shaped like the Telegram pop-up: a sheet on phones, a card on wider screens. */
function InstallSheet({ way, onClose }: { way: InstallWay; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div
      className="inst-pop-wrap"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="inst-pop stack"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inst-pop-title"
        data-testid="install-sheet"
      >
        <img
          className="inst-pop-icon"
          src={`${BASE_PATH}/store-icon-192.png`}
          alt=""
          width={64}
          height={64}
        />
        <strong id="inst-pop-title" className="inst-pop-title">
          {t('Add Haydar to your home screen')}
        </strong>
        <Steps way={way} />
        <button type="button" className="ghost" onClick={onClose} data-testid="install-sheet-close">
          {t('Close')}
        </button>
      </div>
    </div>
  );
}

/**
 * The one button: the browser's own Install question where there is one (Android, computers);
 * inside Telegram or another app, straight to Chrome or Safari (the steps and Copy link open too
 * when the page is still here a moment later); else the steps for this browser (iPhone and iPad).
 */
function useInstallButton() {
  const inst = useInstall();
  const [sheet, setSheet] = useState(false);
  const press = async () => {
    if (inst.way === 'prompt') await inst.prompt();
    else if (inst.way === 'inapp' || inst.way === 'ios-inapp') {
      openInBrowser();
      window.setTimeout(() => {
        if (document.visibilityState === 'visible') setSheet(true);
      }, 1200);
    } else setSheet(true);
  };
  const node =
    sheet && inst.way && inst.way !== 'installed' && inst.way !== 'prompt' ? (
      <InstallSheet way={inst.way} onClose={() => setSheet(false)} />
    ) : null;
  return { way: inst.way, press, node };
}

/**
 * Decided 2026-12-11 (owner): a slim bar under the top bar on the main tabs, until the app is on the
 * home screen. "Not now" hides it on this device for two weeks; Settings keeps the button.
 */
export function InstallBanner() {
  const { way, press, node } = useInstallButton();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    const check = () => setHidden(bannerHidden());
    check();
    window.addEventListener(INSTALL_EVENT, check);
    return () => window.removeEventListener(INSTALL_EVENT, check);
  }, []);
  if (hidden || !bannerWay(way)) return node;
  return (
    <>
      <div className="inst-bar" data-testid="install-banner">
        <img src={`${BASE_PATH}/store-icon-192.png`} alt="" width={36} height={36} />
        <span className="inst-bar-text">
          <strong>{t('Get the Haydar app')}</strong>
          <span className="muted small">
            {way === 'inapp'
              ? t('Open this page in Chrome to install it.')
              : way === 'ios-inapp'
                ? t('Open this page in Safari to install it.')
                : t('Open it from your home screen, like any app.')}
          </span>
        </span>
        <button
          type="button"
          className="small-btn"
          onClick={() => void press()}
          data-testid="install-button"
        >
          {way === 'inapp'
            ? t('Open in Chrome')
            : way === 'ios-inapp'
              ? t('Open in Safari')
              : t('Install')}
        </button>
        <button
          type="button"
          className="inst-bar-x"
          aria-label={t('Not now')}
          onClick={() => {
            hideBanner();
            setHidden(true);
          }}
          data-testid="install-banner-later"
        >
          ×
        </button>
      </div>
      {node}
    </>
  );
}

/** Settings: the same button, always there until the app runs from the home screen. */
export function InstallCard() {
  const { way, press, node } = useInstallButton();
  if (!way || way === 'installed') return null;
  return (
    <>
      <section className="card row between" data-testid="install-card">
        <span className="stack" style={{ gap: 2 }}>
          <strong>{t('Add to home screen')}</strong>
          <span className="muted small">{t('Open it from your home screen, like any app.')}</span>
        </span>
        <button
          type="button"
          className="small-btn"
          onClick={() => void press()}
          data-testid="install-settings-button"
        >
          {way === 'inapp'
            ? t('Open in Chrome')
            : way === 'ios-inapp'
              ? t('Open in Safari')
              : t('Install')}
        </button>
      </section>
      {node}
    </>
  );
}

/**
 * Decided 2026-12-11 (owner): inside Telegram's browser, an icon added to the home screen keeps
 * opening inside Telegram, so on first open a pop-up offers Chrome (Android) or Safari (iPhone),
 * where Install works properly. Nothing is forced: "Continue here", the backdrop or Escape keeps
 * using the page in Telegram, and the pop-up and the Install bar then stay away for three days on
 * this device. Mounted once, in the root layout, so a store link or the sign-in page offers it too.
 */
export function TelegramHandoff() {
  const [open, setOpen] = useState(false);
  const [ios, setIos] = useState(false);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    const standalone =
      !!window.ReactNativeWebView ||
      !!window.HaydarNative ||
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      navigator.standalone === true;
    if (standalone || handoffHidden() || !inTelegram()) return;
    setIos(isIos({ userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints ?? 0 }));
    setOpen(true);
  }, []);
  const stay = () => {
    hideHandoff();
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stay();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  });
  if (!open) return null;
  return (
    <div
      className="inst-pop-wrap"
      onClick={(e) => {
        if (e.target === e.currentTarget) stay();
      }}
    >
      <div
        className="inst-pop stack"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tg-handoff-title"
        data-testid="telegram-handoff"
      >
        <img
          className="inst-pop-icon"
          src={`${BASE_PATH}/store-icon-192.png`}
          alt=""
          width={64}
          height={64}
        />
        <strong id="tg-handoff-title" className="inst-pop-title">
          {ios ? t('Open Haydar in Safari?') : t('Open Haydar in Chrome?')}
        </strong>
        <span className="muted center-text">
          {ios
            ? t(
                'You are in Telegram’s browser. In Safari you can add Haydar to your home screen, and it opens like an app.',
              )
            : t(
                'You are in Telegram’s browser. In Chrome you can add Haydar to your home screen, and it opens like an app, not inside Telegram.',
              )}
        </span>
        <button
          type="button"
          onClick={() => {
            openInBrowser();
            window.setTimeout(() => {
              if (document.visibilityState === 'visible') setTried(true);
            }, 1200);
          }}
          data-testid="telegram-handoff-open"
        >
          {ios ? t('Open in Safari') : t('Open in Chrome')}
        </button>
        {tried ? (
          <>
            <span className="muted small">
              {t(
                'Nothing happened? Look for Open in browser in this app’s ••• or ⋮ menu, or copy the link and paste it there.',
              )}
            </span>
            <CopyButton text={pageLink()} label={t('Copy link')} testId="telegram-handoff-copy" />
          </>
        ) : null}
        <button type="button" className="ghost" onClick={stay} data-testid="telegram-handoff-stay">
          {t('Continue here')}
        </button>
      </div>
    </div>
  );
}
