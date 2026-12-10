'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { get } from '../lib/api';
import { TYPE_LABEL, useSession } from '../lib/session';
import { Icon } from './icons';
import { withBase } from '../lib/base-path';
import { useTruckCount } from '../lib/truck';
import { t } from '../lib/i18n';
import { NOTICE_EVENT } from '../lib/notices';

/*
 * Decided 2026-12-06 (owner): the store app's top navigation and logo area look and work like the
 * Bakery app's (apps/web/src/components/shell.tsx): back arrow, the Haydar logo with
 * "HAYDAR SYSTEMS" over the organization's name, a small ▾ that lists your organizations, and the
 * bell on the right.
 */

const KEY = 'haydar.store.backDepth';
let lastPath: string | null = null;
let poppedBack = false;

function readDepth(): number {
  try {
    return Number(window.sessionStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}
function writeDepth(n: number) {
  try {
    window.sessionStorage.setItem(KEY, String(Math.max(0, n)));
  } catch {
    // Storage blocked: the arrow then goes one level up.
  }
  window.dispatchEvent(new Event('haydar:back-depth'));
}

/** Counts the pages visited in this tab, so the back arrow knows if there is a page before. */
export function useBackTracker() {
  const path = usePathname();
  useEffect(() => {
    const onPop = () => {
      poppedBack = true;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (lastPath === null) {
      lastPath = path;
      return;
    }
    if (path === lastPath) return;
    lastPath = path;
    writeDepth(readDepth() + (poppedBack ? -1 : 1));
    poppedBack = false;
  }, [path]);
  useEffect(
    () => () => {
      lastPath = null;
      writeDepth(0);
    },
    [],
  );
}

/** One level up: /app/orders/123 → /app/orders → /app. */
const parentOf = (path: string) =>
  path.split('/').length > 3 ? path.slice(0, path.lastIndexOf('/')) : '/app';

/** Back to the page before inside the app, else one level up. */
export function useGoBack() {
  const router = useRouter();
  const path = usePathname();
  return () => {
    if (readDepth() > 0) router.back();
    else router.push(parentOf(path));
  };
}

/** The small round back arrow; hidden on Today when there is nowhere to go back to. */
export function BackButton() {
  const path = usePathname();
  const goBack = useGoBack();
  const [depth, setDepth] = useState(0);
  useEffect(() => {
    const sync = () => setDepth(readDepth());
    sync();
    window.addEventListener('haydar:back-depth', sync);
    return () => window.removeEventListener('haydar:back-depth', sync);
  }, []);
  if (path === '/app' && depth === 0) return null;
  return (
    <button
      type="button"
      className="back-btn"
      aria-label={t('Back')}
      title={t('Back')}
      data-testid="back"
      onClick={goBack}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M15 5l-7 7 7 7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/** The logo, "HAYDAR SYSTEMS" and the organization's name; a tap goes to Today. */
export function Brand({ sub, className = 'brand' }: { sub?: string; className?: string }) {
  return (
    <Link href="/app" className={className} aria-label={t('Today')}>
      <img src={withBase('/logo.png')} alt="" />
      <span className="brand-text">
        <span className="brand-system">HAYDAR SYSTEMS</span>
        {sub ? <span className="brand-org">{sub}</span> : null}
      </span>
    </Link>
  );
}

/** Unread notices across all your organizations, counted on the bell (as in the Bakery app). */
function useUnread(): number {
  const path = usePathname();
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () =>
      get<{ items: unknown[] }>('/notifications?unread=true', { org: null })
        .then((r) => live && setN(r.items.length))
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(load, 60_000);
    // A fresh notice (the banner) counts at once.
    window.addEventListener(NOTICE_EVENT, load);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener(NOTICE_EVENT, load);
    };
  }, [path]);
  return n;
}

/** The bell opens Notifications; tapped again there, it closes them and goes back. */
export function BellButton({ side = false }: { side?: boolean }) {
  const path = usePathname();
  const goBack = useGoBack();
  const n = useUnread();
  const open = path === '/app/notifications';
  const label = open ? t('Close notifications') : t('Notifications');
  return (
    <Link
      href="/app/notifications"
      aria-label={side ? undefined : label}
      title={label}
      aria-current={open ? 'page' : undefined}
      className={side ? (open ? 'on' : '') : open ? 'bell-btn on' : 'bell-btn'}
      data-testid="bell"
      onClick={(e) => {
        if (!open) return;
        e.preventDefault();
        goBack();
      }}
    >
      <span className="bell-wrap">
        <Icon name="bell" />
        {n ? (
          <span className="bell-count" data-testid="bell-count">
            {n > 99 ? '99+' : n}
          </span>
        ) : null}
      </span>
      {side ? t('Notifications') : null}
    </Link>
  );
}

/** The truck on top: orders saved to finish later (store admins only). */
export function TruckButton() {
  const n = useTruckCount(true);
  const path = usePathname();
  const open = path === '/app/truck';
  const label = n ? t('Truck ({n})', { n }) : t('Truck');
  return (
    <Link
      href="/app/truck"
      aria-label={label}
      title={label}
      aria-current={open ? 'page' : undefined}
      className={open ? 'bell-btn truck-btn on' : 'bell-btn truck-btn'}
      data-testid="truck"
    >
      <span className="bell-wrap">
        <Icon name="truckOpen" />
        {n ? (
          <span className="bell-count truck-count" data-testid="truck-count">
            {n > 99 ? '99+' : n}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/**
 * The small ▾ beside the organization's name: lists your stores, distributors and bakeries and
 * switches with one tap. Bakeries open in the Bakery app (decided 2026-12-04).
 */
export function OrgSwitch() {
  const { org, orgs, chooseOrg } = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <span className="org-pick" ref={box}>
      <button
        type="button"
        className={open ? 'org-pick-btn on' : 'org-pick-btn'}
        aria-label={t('Switch organization')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="down" size={18} />
      </button>
      {open ? (
        <span className="org-pick-list" role="menu" aria-label={t('Switch organization')}>
          {orgs.map((m) => {
            const here = m.organization.id === org?.organization.id;
            const bakery = m.organization.type === 'provider';
            return (
              <button
                key={m.organization.id}
                type="button"
                role="menuitemradio"
                aria-checked={here}
                className={here ? 'here' : ''}
                onClick={() => {
                  setOpen(false);
                  if (here) return;
                  // A bakery: the layout opens the Bakery app at that bakery.
                  chooseOrg(m.organization.id);
                  if (!bakery) router.push('/app');
                }}
              >
                <span className="org-pick-name">
                  <b>{m.organization.name}</b>
                  <span className="muted small">
                    {m.role === 'admin' ? t('Admin') : t('Employee')} ·{' '}
                    {t(TYPE_LABEL[m.organization.type])}
                    {bakery ? t(' · opens the Bakery app') : ''}
                  </span>
                </span>
                {here ? <Icon name="check" size={18} /> : null}
              </button>
            );
          })}
          <Link
            href="/signup"
            className="org-pick-add"
            role="menuitem"
            onClick={() => setOpen(false)}
          >
            <Icon name="plus" size={18} /> {t('Add a store or distributor')}
          </Link>
        </span>
      ) : null}
    </span>
  );
}

/** The logo block on the landing, sign-in and sign-up pages: the Haydar logo and "Haydar Store". */
export function SiteBrand({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="brand site-brand" aria-label="Haydar Store">
      <img src={withBase('/logo.png')} alt="" />
      <span className="brand-text">
        <span className="brand-system">HAYDAR SYSTEMS</span>
        <span className="brand-org">Haydar Store</span>
      </span>
    </Link>
  );
}
