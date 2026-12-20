'use client';
import { type MapLinks, type Place, kakaoLinks, naverLinks, onPhone } from '../../lib/directions';
import { t } from '../../lib/i18n';

/** How long the app gets to open before the website opens instead. */
const APP_WAIT_MS = 1500;

function open(links: MapLinks) {
  if (!onPhone(navigator.userAgent)) {
    window.open(links.web, '_blank', 'noopener');
    return;
  }
  // The app opening hides this page; if it is still showing, the app is not installed.
  const timer = window.setTimeout(() => {
    if (document.visibilityState === 'visible') window.location.href = links.web;
  }, APP_WAIT_MS);
  const gone = () => {
    if (document.visibilityState === 'hidden') window.clearTimeout(timer);
  };
  document.addEventListener('visibilitychange', gone, { once: true });
  window.location.href = links.app;
}

/** Decided 2026-12-16 (owner): directions to the store in KakaoMap or Naver Map. */
export function Directions({ place }: { place: Place }) {
  return (
    <div className="directions" data-testid="directions">
      <span className="muted small">{t('Directions')}</span>
      <div className="row" style={{ gap: 8 }}>
        <button
          type="button"
          className="ghost"
          onClick={() => open(kakaoLinks(place))}
          aria-label={t('Directions in {app}', { app: t('KakaoMap') })}
          data-testid="directions-kakao"
        >
          {t('KakaoMap')}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => open(naverLinks(place, window.location.hostname || 'haypay'))}
          aria-label={t('Directions in {app}', { app: t('Naver Map') })}
          data-testid="directions-naver"
        >
          {t('Naver Map')}
        </button>
      </div>
    </div>
  );
}
