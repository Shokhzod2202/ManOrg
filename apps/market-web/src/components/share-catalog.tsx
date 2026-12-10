'use client';
import { useRef, useState } from 'react';
import { ErrorNote } from './ui';
import { Qr } from './qr';
import { Switch } from './settings-sections';
import { get, patch, post } from '../lib/api';
import { useAction, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

export interface CatalogLink {
  id: string;
  token: string;
  path: string;
  showPrices: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

interface State {
  link: CatalogLink | null;
  last30Days: { views: number; requests: number; orders: number };
}

/**
 * Decided 2026-12-10 (owner, CAT-1, CAT-3, CAT-9): Catalog → Share catalog. The link anyone can
 * open without an account, with Copy, the phone's share sheet and a QR code to print. Prices show
 * by default and can be hidden. New link or Turn off stops the old one. Below, what the link
 * brought in the last 30 days.
 */
export function ShareCatalog() {
  const state = useLoad(() => get<State>('/market/catalog-link'));
  const act = useAction();
  const [copied, setCopied] = useState(false);
  const qr = useRef<HTMLDivElement>(null);
  const link = state.data?.link ?? null;
  const url = link && typeof window !== 'undefined' ? `${window.location.origin}${link.path}` : '';

  const make = async (replace: boolean) => {
    if (replace && !window.confirm(t('Make a new link? The current link stops working.'))) return;
    if (await act.run(() => post('/market/catalog-link'))) await state.reload();
  };
  const turnOff = async () => {
    if (
      !window.confirm(t('Turn the catalog link off? Anyone opening it is told it was turned off.'))
    )
      return;
    if (await act.run(() => post('/market/catalog-link/off'))) await state.reload();
  };
  const prices = async (showPrices: boolean) => {
    if (await act.run(() => patch('/market/catalog-link', { showPrices }))) await state.reload();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      act.setError(t('Copy did not work here. Select the link and copy it.'));
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: t('Our wholesale catalog'), url });
    } catch {
      /* closed, or sharing is not available: Copy still works */
    }
  };
  const print = () => {
    const w = window.open('', '_blank', 'width=480,height=640');
    if (!w || !qr.current) return;
    const doc = w.document;
    doc.title = t('Our wholesale catalog');
    const box = doc.createElement('div');
    box.style.cssText = 'font-family:sans-serif;text-align:center;padding:24px';
    const h = doc.createElement('h2');
    h.textContent = t('Scan to see our catalog');
    const code = doc.createElement('div');
    code.style.cssText = 'width:320px;height:320px;margin:0 auto';
    // The QR library's SVG for our own link, as drawn on this screen.
    code.innerHTML = qr.current.querySelector('.qr')?.innerHTML ?? '';
    const p = doc.createElement('p');
    p.textContent = url;
    box.append(h, code, p);
    doc.body.append(box);
    w.print();
  };

  if (state.loading && !state.data) return <div className="card empty">{t('Loading…')}</div>;
  const n = state.data?.last30Days;
  return (
    <section className="card stack" data-testid="share-catalog">
      <div>
        <h2 style={{ margin: 0 }}>{t('Share catalog')}</h2>
        <span className="muted small">
          {t(
            'Anyone with the link sees your products, without an account. To order, a store signs in or creates an account, and you accept new stores as usual. Stock, costs, other stores and price tiers never show.',
          )}
        </span>
      </div>
      {link ? (
        <>
          <div className="row">
            <input
              readOnly
              value={url}
              aria-label={t('Catalog link')}
              onFocus={(e) => e.currentTarget.select()}
              style={{ flex: 1, minWidth: 0 }}
              data-testid="catalog-url"
            />
            <button type="button" onClick={() => void copy()} data-testid="catalog-copy">
              {copied ? t('Copied') : t('Copy')}
            </button>
            {typeof navigator !== 'undefined' && 'share' in navigator ? (
              <button type="button" className="ghost" onClick={() => void share()}>
                {t('Share')}
              </button>
            ) : null}
          </div>
          <div className="row wrap" style={{ alignItems: 'flex-start' }}>
            <div ref={qr}>
              <Qr text={url} size={160} label={t('QR code for the catalog link')} />
            </div>
            <div className="stack" style={{ flex: 1, minWidth: 200 }}>
              <Switch
                label={t('Show prices to the public')}
                checked={link.showPrices}
                disabled={act.busy}
                onChange={(v) => void prices(v)}
              />
              <span className="muted small">
                {link.showPrices
                  ? t('Everyone sees your list price per item and per box, and sales.')
                  : t('Visitors see “Sign in to see your price”.')}
              </span>
              <div className="row wrap">
                <button type="button" className="ghost" onClick={print}>
                  {t('Print QR code')}
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={act.busy}
                  onClick={() => void make(true)}
                >
                  {t('New link')}
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={act.busy}
                  onClick={() => void turnOff()}
                  data-testid="catalog-off"
                >
                  {t('Turn off')}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <button
          type="button"
          disabled={act.busy}
          onClick={() => void make(false)}
          data-testid="catalog-create"
        >
          {t('Create catalog link')}
        </button>
      )}
      {n ? (
        <div className="row wrap small" data-testid="catalog-stats">
          <span className="muted">{t('Last 30 days')}:</span>
          <span>{t('{n} views', { n: n.views })}</span>
          <span>·</span>
          <span>{t('{n} stores asked to buy', { n: n.requests })}</span>
          <span>·</span>
          <span>{t('{n} orders', { n: n.orders })}</span>
        </div>
      ) : null}
      <ErrorNote error={act.error ?? state.error} />
    </section>
  );
}
