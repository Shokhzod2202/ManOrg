'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { get } from '../lib/api';
import { ErrorNote } from './ui';
import { getLocale, LOCALES, t, useLocale, type Locale } from '../lib/i18n';
import { posterCopyFor } from '../lib/poster/copy';
import { posterFontFaceCss } from '../lib/poster/font-urls';
import {
  BRAND_SIZE,
  BRAND_TOP,
  CARD_H,
  CARD_TOP,
  CHIP_GAP,
  CHIP_H,
  CHIP_TEXT,
  CHIPS_TOP,
  HEAD_MAX,
  HEAD_TOP,
  HERO_CURVE,
  HERO_H,
  KICKER_SIZE,
  KICKER_TOP,
  PILL_H,
  STEP_SIZE,
  STEPS_TOP,
  TAG_SIZE,
  TAG_TOP,
} from '../lib/poster/layout';
import {
  pickPosterBonus,
  posterHost,
  posterQrText,
  qrSvg,
  storeInitial,
  type CouponOffer,
  type PosterBonus,
} from '../lib/poster/model';
import { useLoad } from '../lib/use-load';
import './join-poster.css';

/** Shrinks a one-line (or a stack of nowrap lines) so it stays inside its box. */
function useFit<T extends HTMLElement>(maxMm: number, text: string): Ref<T> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      el.style.fontSize = `${maxMm}mm`;
      const box = el.clientWidth;
      const nodes = el.children.length > 0 ? [...el.children] : [el];
      const widest = Math.max(...nodes.map((node) => (node as HTMLElement).scrollWidth));
      if (widest > box && box > 0) el.style.fontSize = `${(maxMm * box) / widest}mm`;
    };
    apply();
    let gone = false;
    void document.fonts?.ready.then(() => {
      if (!gone) apply();
    });
    return () => {
      gone = true;
    };
  }, [maxMm, text]);
  return ref;
}

/**
 * Decided 2026-12-12: the join poster shows on screen and downloads as an A3 PDF.
 * The language menu beside Download PDF sets both, and starts on the app language.
 */

function Ico({ name }: { name: 'camera' | 'scan' | 'gift' | 'bank' | 'send' }) {
  if (name === 'send') {
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path
          fill="#fff"
          d="M40.6 8.2 6.9 21.3c-2.3.9-2.3 2.2-.4 2.8l8.6 2.7 3.3 10.1c.4 1.1.2 1.6 1.4 1.6.9 0 1.3-.4 1.8-.9l4.2-4.1 8.7 6.4c1.6.9 2.8.4 3.2-1.5l5.7-26.9c.6-2.3-.9-3.4-2.9-2.6zM18.4 25.9 35.6 15c.8-.5 1.6-.2 1 .3L23.3 28.1l-.5 7z"
        />
      </svg>
    );
  }
  const stroke = name === 'camera' ? 3.6 : 3.4;
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      stroke="#fff"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === 'camera' ? (
        <>
          <path d="M6 15a3 3 0 0 1 3-3h6l3-4h12l3 4h6a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z" />
          <circle cx="24" cy="24" r="7" />
        </>
      ) : null}
      {name === 'scan' ? (
        <>
          <path d="M6 16V9a3 3 0 0 1 3-3h7M32 6h7a3 3 0 0 1 3 3v7M42 32v7a3 3 0 0 1-3 3h-7M16 42H9a3 3 0 0 1-3-3v-7" />
          <path d="M14 16v16M20 16v16M26 16v16M31 16v16M35 16v16" strokeWidth="2.6" />
        </>
      ) : null}
      {name === 'gift' ? (
        <>
          <rect x="7" y="18" width="34" height="9" rx="2.5" />
          <path d="M10 27v14a2 2 0 0 0 2 2h24a2 2 0 0 0 2-2V27M24 18v25" />
          <path d="M24 18c-3-8-12-8-12-3.5S19 18 24 18zM24 18c3-8 12-8 12-3.5S29 18 24 18z" />
        </>
      ) : null}
      {name === 'bank' ? (
        <>
          <path d="M6 19 24 7l18 12z" />
          <path d="M11 22v13M20 22v13M28 22v13M37 22v13M6 40h36" />
        </>
      ) : null}
    </svg>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.45);
  useLayoutEffect(() => {
    const box = frame.current;
    const page = sheet.current;
    if (!box || !page) return;
    const apply = () => {
      const natural = page.offsetWidth;
      if (natural > 0 && box.clientWidth > 0) setScale(box.clientWidth / natural);
    };
    apply();
    const watcher = new ResizeObserver(apply);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, []);
  return (
    <div className="poster-frame" ref={frame} data-testid="poster-preview">
      <div className="poster-sheet" ref={sheet} style={{ transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

function Fresh({ text }: { text: string }) {
  if (text.startsWith('★')) {
    return (
      <span className="poster-new" style={{ fontSize: '8mm' }}>
        <i>★</i>
        {text.slice(1)}
      </span>
    );
  }
  return (
    <span className="poster-new" style={{ fontSize: '8mm' }}>
      {text}
    </span>
  );
}

async function pngBytes(blob: Blob, raw: Uint8Array): Promise<Uint8Array | null> {
  if (raw[0] === 0x89 && raw[1] === 0x50) return raw;
  if (raw[0] === 0xff && raw[1] === 0xd8) return raw;
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    bitmap.close();
    return png ? new Uint8Array(await png.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

export function JoinPoster({ joinUrl, storeName }: { joinUrl: string; storeName: string }) {
  const appLocale = useLocale();
  const [locale, setPosterLocale] = useState(getLocale);
  const picked = useRef(false);
  useEffect(() => {
    if (!picked.current) setPosterLocale(appLocale);
  }, [appLocale]);

  const profile = useLoad(() => get<{ name: string; logoUrl: string | null }>('/market/profile'));
  const offers = useLoad(() => get<{ offers: CouponOffer[] }>('/checkout/coupon-offers'));
  const name = profile.data?.name || storeName;
  const bonus: PosterBonus | null = pickPosterBonus(offers.data?.offers ?? []);
  const copy = posterCopyFor(locale, bonus);
  const kickerRef = useFit<HTMLDivElement>(KICKER_SIZE, copy.kicker);
  const headRef = useFit<HTMLHeadingElement>(HEAD_MAX, `${copy.line1}\n${copy.line2}`);
  const tagRef = useFit<HTMLDivElement>(TAG_SIZE, copy.tagline);
  const host = safeHost(joinUrl);
  const code = safeQr(joinUrl);

  const [logoShown, setLogoShown] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<Uint8Array | null>(null);
  useEffect(() => {
    const url = profile.data?.logoUrl;
    if (!url) {
      setLogoShown(null);
      setLogoFile(null);
      return;
    }
    let gone = false;
    let shown: string | null = null;
    void (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const blob = await res.blob();
        const raw = new Uint8Array(await blob.arrayBuffer());
        const png = await pngBytes(blob, raw);
        shown = URL.createObjectURL(blob);
        if (gone) {
          URL.revokeObjectURL(shown);
          return;
        }
        setLogoShown(shown);
        setLogoFile(png);
      } catch {
        if (!gone) {
          setLogoShown(null);
          setLogoFile(null);
        }
      }
    })();
    return () => {
      gone = true;
      if (shown) URL.revokeObjectURL(shown);
    };
  }, [profile.data?.logoUrl]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const { downloadPosterPdf } = await import('../lib/poster/pdf');
      await downloadPosterPdf({ joinUrl, storeName: name, locale, bonus, logo: logoFile });
    } catch (err) {
      console.error(err);
      setError(t('Could not make the PDF. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const chips = [
    { icon: 'scan' as const, text: copy.scanChip },
    ...(copy.bonusPay && copy.bonusGet
      ? [{ icon: 'gift' as const, text: copy.bonusPay, accent: copy.bonusGet }]
      : []),
    { icon: 'bank' as const, text: copy.payChip },
    { icon: 'send' as const, text: copy.alertChip },
  ];

  return (
    <div className="poster-block" data-testid="qr-poster" data-poster-locale={locale}>
      <style>{posterFontFaceCss()}</style>
      <Frame>
        <div
          className="poster-hero"
          style={{
            height: `${HERO_H}mm`,
            borderRadius: `0 0 50% 50% / 0 0 ${HERO_CURVE}mm ${HERO_CURVE}mm`,
          }}
        >
          <div
            className="poster-ring"
            style={{ width: '150mm', height: '150mm', right: '-55mm', top: '-30mm' }}
          />
          <div
            className="poster-ring"
            style={{ width: '95mm', height: '95mm', left: '-35mm', top: '135mm' }}
          />
          <div
            className="poster-dot"
            style={{ width: '40mm', height: '40mm', right: '20mm', top: '100mm' }}
          />
        </div>
        <div className="poster-top" style={{ top: `${BRAND_TOP}mm`, height: '17mm' }}>
          <div className="poster-brand" style={{ fontSize: `${BRAND_SIZE}mm` }}>
            <div className="poster-logo">
              {logoShown ? <img src={logoShown} alt="" /> : storeInitial(name)}
            </div>
            <span className="poster-name">{name}</span>
          </div>
          <Fresh text={copy.fresh} />
        </div>
        <div
          ref={kickerRef}
          className="poster-kicker"
          style={{ top: `${KICKER_TOP}mm`, fontSize: `${KICKER_SIZE}mm` }}
        >
          {copy.kicker}
        </div>
        <h2
          ref={headRef}
          className="poster-head"
          style={{ top: `${HEAD_TOP}mm`, fontSize: `${HEAD_MAX}mm` }}
        >
          <span>{copy.line1}</span>
          <em>{copy.line2}</em>
        </h2>
        <div
          ref={tagRef}
          className="poster-tag"
          style={{ top: `${TAG_TOP}mm`, fontSize: `${TAG_SIZE}mm` }}
        >
          {copy.tagline}
        </div>
        <div className="poster-card" style={{ top: `${CARD_TOP}mm`, height: `${CARD_H}mm` }}>
          <div className="poster-pill" style={{ fontSize: '9mm', height: `${PILL_H}mm` }}>
            <Ico name="camera" />
            {copy.scan}
          </div>
          <div
            className="poster-qr"
            role="img"
            aria-label={copy.scan}
            dangerouslySetInnerHTML={code ? { __html: code } : undefined}
          />
          <div className="poster-url" style={{ fontSize: '11mm' }}>
            {host}
          </div>
        </div>
        <div className="poster-steps" style={{ top: `${STEPS_TOP}mm`, fontSize: `${STEP_SIZE}mm` }}>
          {copy.steps.map((step, i) => (
            <div className="poster-step" key={step}>
              <b>{i + 1}</b>
              <span>{step}</span>
            </div>
          ))}
        </div>
        <div
          className="poster-chips"
          style={{ top: `${CHIPS_TOP}mm`, gap: `${CHIP_GAP}mm`, fontSize: `${CHIP_TEXT}mm` }}
        >
          {chips.map((chip) => (
            <div className="poster-chip" key={chip.icon} style={{ height: `${CHIP_H}mm` }}>
              <span className="ic">
                <Ico name={chip.icon} />
              </span>
              <span>
                {chip.text}
                {'accent' in chip && chip.accent ? (
                  <>
                    {' '}
                    <small>{chip.accent}</small>
                  </>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      </Frame>
      <div className="row poster-actions">
        <select
          data-testid="poster-language"
          aria-label={t('Poster language')}
          value={locale}
          onChange={(e) => {
            picked.current = true;
            setPosterLocale(e.target.value as Locale);
          }}
        >
          {LOCALES.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          data-testid="poster-download"
          disabled={busy}
          onClick={() => void download()}
        >
          {busy ? t('Making the PDF…') : t('Download PDF')}
        </button>
      </div>
      <ErrorNote error={error} />
    </div>
  );
}

function safeHost(joinUrl: string): string {
  try {
    return posterHost(joinUrl);
  } catch {
    return '';
  }
}

function safeQr(joinUrl: string): string {
  try {
    return qrSvg(posterQrText(joinUrl));
  } catch {
    return '';
  }
}
