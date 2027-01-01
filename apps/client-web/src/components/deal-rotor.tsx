'use client';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { COUNT_MS, countingPrice, type Deal, SLIDE_MS, slideAt } from '../lib/deals';
import { won } from '../lib/format';
import { t } from '../lib/i18n';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Owner, 2027-01-01: the greeting and the store's name show first; then the app-only prices take
 * turns with them, one product for 6 seconds at a time. It waits while it is touched or focused, and
 * while the page is in the background. A phone set to reduce motion gets a plain fade.
 */
export function DealRotor({
  deals,
  href,
  children,
}: {
  deals: Deal[];
  href: string;
  /** The greeting and the store's name. */
  children: ReactNode;
}) {
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  const n = deals.length;
  useEffect(() => {
    setStep(0);
    setHeld(false);
  }, [href, n]);
  useEffect(() => {
    if (!n || held) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setStep((s) => s + 1);
    }, SLIDE_MS);
    return () => clearInterval(timer);
  }, [n, held]);

  const at = slideAt(step, n);
  const before = step > 0 ? slideAt(step - 1, n) : null;
  const moved = step > 0 && at !== before;
  return (
    <div
      className="app-bar-title rotor"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div
        className={`rotor-hello${at !== null ? ' gone' : moved ? ' back' : ''}`}
        inert={at !== null}
      >
        {children}
      </div>
      {moved && before !== null ? (
        <DealSlide key={`${step - 1}`} deal={deals[before]!} href={href} leaving />
      ) : null}
      {at !== null ? <DealSlide key={`${step}`} deal={deals[at]!} href={href} /> : null}
    </div>
  );
}

function DealSlide({ deal, href, leaving }: { deal: Deal; href: string; leaving?: boolean }) {
  const [price, setPrice] = useState(leaving ? deal.price : deal.was);
  useEffect(() => {
    if (leaving || calm()) {
      setPrice(deal.price);
      return;
    }
    let frame = 0;
    // The old price is read first, then it falls.
    const from = performance.now() + 700;
    const tick = (now: number) => {
      const part = (now - from) / COUNT_MS;
      setPrice(countingPrice(deal, part));
      if (part < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [deal, leaving]);
  return (
    <Link
      href={href}
      className={`deal${leaving ? ' leaving' : ''}`}
      aria-hidden={leaving || undefined}
      tabIndex={leaving ? -1 : undefined}
      aria-label={t('{name} on sale: {price}, was {was}', {
        name: deal.name,
        price: won(deal.price),
        was: won(deal.was),
      })}
      data-testid={leaving ? undefined : 'bar-deal'}
    >
      <span className="deal-pic">
        {deal.imageUrl ? (
          <img src={deal.imageUrl} alt="" />
        ) : (
          <span className="ph" aria-hidden="true" />
        )}
        <span className="deal-tag">{t('SALE')}</span>
      </span>
      <span className="deal-text">
        <span className="deal-name">{deal.name}</span>
        <span className="deal-line">
          <b data-testid={leaving ? undefined : 'bar-deal-price'}>{won(price)}</b>
          <span className="deal-off">−{deal.percent}%</span>
          <span className="deal-was">{won(deal.was)}</span>
        </span>
      </span>
    </Link>
  );
}
