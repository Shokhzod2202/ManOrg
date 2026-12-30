'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BASE_PATH } from '../lib/base';
import { savedJoin, SIGN_IN_EVENT } from '../lib/guest';
import { LanguagePicker, t } from '../lib/i18n';
import { joinTarget } from '../lib/join-target';
import { nextQuery } from '../lib/next-page';
import { useSession } from '../lib/session';
import { barBack, showAppBar } from '../lib/tabs';
import { Icon } from './icons';
import { Scanner } from './scanner';

/**
 * Create an account and Sign in, coming back to `next` (the screen the guest was on). A guest who
 * came in by a store's link or QR poster comes back through that link instead, so the new
 * account joins the store with one tap.
 */
export function AuthButtons({ next }: { next: string }) {
  const [join] = useState(() => savedJoin());
  const to = join ? `/join/${join.storeId}/${join.token}${join.fromQr ? '?src=qr' : ''}` : next;
  return (
    <>
      <Link className="btn" href={`/signup${nextQuery(to)}`} data-testid="guest-sign-up">
        {t('Create an account')}
      </Link>
      <Link className="btn ghost" href={`/signin${nextQuery(to)}`} data-testid="guest-sign-in">
        {t('Sign in')}
      </Link>
    </>
  );
}

/**
 * Decided 2026-12-15 (owner, guest mode): tapping something that needs an account shows this
 * short sheet; there is no sign-up pop-up on arrival.
 */
export function SignInSheet() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(SIGN_IN_EVENT, show);
    return () => window.removeEventListener(SIGN_IN_EVENT, show);
  }, []);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  if (!open) return null;
  return (
    <div
      className="sheet-wrap"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        className="sheet guest-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-sheet-title"
        data-testid="sign-in-sheet"
      >
        <span className="grab" aria-hidden />
        <strong id="guest-sheet-title" className="guest-sheet-title">
          {t('Sign in or create an account to use this')}
        </strong>
        <span className="muted small">
          {t('Looking around and checking prices work without an account.')}
        </span>
        <AuthButtons next={path} />
        <button type="button" className="ghost" onClick={() => setOpen(false)}>
          {t('Not now')}
        </button>
      </div>
    </div>
  );
}

/** A screen that needs an account, opened by a guest (a link, or the address typed in). */
export function GuestLocked() {
  const path = usePathname();
  return (
    <div className="stack" data-testid="guest-locked">
      <header className="top">
        {/* The top bar has its own back arrow on some of these screens: never show two. */}
        {showAppBar(path) && barBack(path) ? null : (
          <Link href="/app/scan" className="icon-btn" aria-label={t('Back')}>
            <Icon name="back" />
          </Link>
        )}
        <h1 className="wrap">{t('Sign in or create an account to use this')}</h1>
      </header>
      <section className="card stack">
        <span className="muted">
          {t('Looking around and checking prices work without an account.')}
        </span>
        <AuthButtons next={path} />
      </section>
    </div>
  );
}

/**
 * A guest with no store yet: what the app does (value first) and how to open a store, by its QR
 * poster or its link. No account is asked for here.
 */
export function GuestWelcome() {
  const router = useRouter();
  const { setLanguage } = useSession();
  const [link, setLink] = useState('');
  const [bad, setBad] = useState(false);
  const open = (text: string, fromQr: boolean) => {
    const to = joinTarget(text);
    if (!to) {
      setBad(true);
      return;
    }
    setBad(false);
    router.push(`/join/${to.storeId}/${to.token}${fromQr ? '?src=qr' : ''}`);
  };
  return (
    <div className="stack welcome" data-testid="guest-welcome">
      <header className="welcome-hero">
        <img src={`${BASE_PATH}/haypay-icon.svg`} alt="" width={56} height={56} />
        <div>
          <h1>{t('Welcome!')}</h1>
          <p className="muted">
            {t('Shop without the queue: scan, pay on your phone and walk out.')}
          </p>
        </div>
      </header>
      <section className="card stack" data-testid="guest-open-store">
        <h2 style={{ margin: 0 }}>{t('Open a store')}</h2>
        <span className="muted small">
          {t('Stores that use Haydar have a QR poster at the door, or send you a link.')}
        </span>
        <Scanner compact label={t('Scan the store’s QR poster')} onCode={(c) => open(c, true)} />
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            open(link, false);
          }}
        >
          <input
            className="grow"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder={t('Or paste the store’s link')}
            aria-label={t('Store link')}
          />
          <button disabled={!link.trim()}>{t('Open')}</button>
        </form>
        {bad ? (
          <div className="notice error">
            {t('That is not a store link. Scan the QR poster, or ask the store for its link.')}
          </div>
        ) : null}
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>{t('How it works')}</h2>
        <ol className="welcome-how">
          <li>
            <Icon name="scan" /> {t('Scan each item as you pick it up.')}
          </li>
          <li>
            <Icon name="tag" /> {t('Pay by bank transfer or a coupon, right on your phone.')}
          </li>
          <li>
            <Icon name="receipt" /> {t('Show your pass at the door and go.')}
          </li>
        </ol>
      </section>
      <section className="card stack">
        <b>{t('Already have an account?')}</b>
        <AuthButtons next="/app/scan" />
        <div className="row between">
          <span>{t('Language')}</span>
          <LanguagePicker onChange={setLanguage} />
        </div>
      </section>
    </div>
  );
}
