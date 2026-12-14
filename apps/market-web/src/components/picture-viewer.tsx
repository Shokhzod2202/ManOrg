'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-10 (owner): a product's pictures, opened from its card. The first picture is
 * the one the catalog shows; the others are seen here. Close with ✕, Escape or a tap outside;
 * arrows, swipes and the small pictures move between them.
 */
export function PictureViewer({
  urls,
  thumbs,
  name,
  onClose,
}: {
  /** The originals. Only the picture on screen is requested. */
  urls: string[];
  /** Small copies, one per original. Left out, the originals are the pictures. */
  thumbs?: (string | null)[];
  name: string;
  onClose: () => void;
}) {
  const [i, setI] = useState(0);
  const [touchX, setTouchX] = useState<number | null>(null);
  const [fullReady, setFullReady] = useState(false);
  const n = urls.length;
  const go = (d: number) => setI((v) => (v + d + n) % n);
  const thumb = thumbs?.[i] || urls[i] || '';
  const full = urls[i] ?? '';
  const swap = Boolean(full && thumb && full !== thumb);
  // Drop the previous original before paint, so the small copy stays up while the next one loads.
  const fullKey = `${i}\0${full}`;
  const [shownKey, setShownKey] = useState(fullKey);
  if (shownKey !== fullKey) {
    setShownKey(fullKey);
    setFullReady(false);
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  // The page behind stays still while the pictures are open.
  useEffect(() => {
    const scroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = scroll;
    };
  }, []);
  if (!n || typeof document === 'undefined') return null;
  // Outside the card, so a faded (unavailable) card does not fade the pictures.
  return createPortal(
    <div
      className="pic-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={t('Pictures of {name}', { name })}
      onClick={onClose}
      data-testid="picture-viewer"
    >
      <button
        type="button"
        className="pic-viewer-close"
        onClick={onClose}
        aria-label={t('Close')}
        autoFocus
      >
        ✕
      </button>
      <div
        className="pic-viewer-main"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => setTouchX(e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          const end = e.changedTouches[0]?.clientX;
          if (touchX !== null && end !== undefined && Math.abs(end - touchX) > 40)
            go(end < touchX ? 1 : -1);
          setTouchX(null);
        }}
      >
        <img
          src={thumb}
          alt={name}
          width={360}
          height={360}
          decoding="async"
          data-testid="picture-preview"
        />
        {swap ? (
          <img
            className={fullReady ? 'pic-viewer-full on' : 'pic-viewer-full'}
            src={full}
            alt=""
            width={360}
            height={360}
            decoding="async"
            onLoad={() => setFullReady(true)}
            data-testid="picture-full"
          />
        ) : null}
        {swap && !fullReady ? (
          <span className="pic-viewer-loading" role="status" data-testid="picture-loading">
            {t('Loading…')}
          </span>
        ) : null}
        {n > 1 ? (
          <>
            <button
              type="button"
              className="pic-viewer-nav prev"
              onClick={() => go(-1)}
              aria-label={t('Previous picture')}
            >
              ‹
            </button>
            <button
              type="button"
              className="pic-viewer-nav next"
              onClick={() => go(1)}
              aria-label={t('Next picture')}
            >
              ›
            </button>
          </>
        ) : null}
      </div>
      {n > 1 ? (
        <div className="pic-viewer-thumbs" onClick={(e) => e.stopPropagation()}>
          <span className="pic-viewer-count">
            {i + 1} / {n}
          </span>
          {urls.map((u, k) => {
            const small = thumbs?.[k] || u;
            return (
              <button
                key={u}
                type="button"
                className={k === i ? 'on' : ''}
                onClick={() => setI(k)}
                aria-label={t('Picture {n}', { n: k + 1 })}
              >
                <img src={small} alt="" width={48} height={48} loading="lazy" decoding="async" />
              </button>
            );
          })}
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
