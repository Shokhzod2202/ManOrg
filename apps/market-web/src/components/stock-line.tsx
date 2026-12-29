'use client';
import { type ReactNode, useState } from 'react';
import { Icon } from './icons';
import { PictureViewer } from './picture-viewer';
import { get } from '../lib/api';
import { t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';

/**
 * Decided 2026-12-26 (owner): one line for every stock list, made to be checked quickly: the
 * name, one short line under it, the number, and for store admins a small truck button. No
 * picture box; a tap on the name opens the item, with its picture when it has one.
 * Decided 2026-12-29 (owner): a store admin can stop selling an item on every line. The line then
 * says so and offers Sell again in place of its number and buttons.
 */
export function StockLine({
  name,
  meta,
  number,
  open,
  onToggle,
  onOrder,
  ordered,
  stopped,
  onSelling,
  testId,
  children,
}: {
  name: string;
  meta: ReactNode;
  number: ReactNode;
  open: boolean;
  onToggle: () => void;
  /** Set where the item can be ordered: a store admin, on a list of what to order. */
  onOrder?: () => void;
  /** It went on a truck or into an order while this page was open. */
  ordered?: boolean;
  /** The store no longer sells it. */
  stopped?: boolean;
  /** Set for a store admin: stops selling it (false) or sells it again (true). */
  onSelling?: (selling: boolean) => void;
  testId: string;
  /** The opened item. */
  children?: ReactNode;
}) {
  return (
    <div className={open ? 'stock-line open' : 'stock-line lazy-row'}>
      <div className="stock-line-row">
        <button
          type="button"
          className="stock-line-main"
          data-testid={testId}
          aria-expanded={open}
          onClick={onToggle}
        >
          <span className="stock-line-text">
            <b className={stopped ? 'muted' : undefined}>{name}</b>
            <span className="muted small">{stopped ? t('Stopped selling') : meta}</span>
          </span>
          {stopped && onSelling ? null : <span className="stock-line-num">{number}</span>}
        </button>
        {stopped && onSelling ? (
          <button
            type="button"
            className="ghost small"
            data-testid="sell-again"
            aria-label={t('Sell {name} again', { name })}
            onClick={() => onSelling(true)}
          >
            {t('Sell again')}
          </button>
        ) : null}
        {onOrder && !stopped ? (
          <button
            type="button"
            className={ordered ? 'stock-line-truck done' : 'stock-line-truck'}
            data-testid="stock-add-truck"
            aria-label={
              ordered ? t('Added. Add more {name}', { name }) : t('Add {name} to truck', { name })
            }
            title={t('Add to truck')}
            onClick={onOrder}
          >
            <span className="stock-line-truck-face">
              <Icon name={ordered ? 'check' : 'truckOpen'} size={20} />
            </span>
          </button>
        ) : null}
        {onSelling && !stopped ? (
          <button
            type="button"
            className="stock-line-truck stock-line-stop"
            data-testid="stop-selling"
            aria-label={t('Stop selling {name}', { name })}
            title={t('Stop selling')}
            onClick={() => onSelling(false)}
          >
            <Icon name="hide" size={20} />
          </button>
        ) : null}
      </div>
      {open ? children : null}
    </div>
  );
}

/** What the number on the right means, once above the list instead of on every line. */
export function StockLineHead({
  number,
  truck,
  selling,
}: {
  number: string;
  truck: boolean;
  selling: boolean;
}) {
  return (
    <div className="stock-line-head muted small" aria-hidden>
      <span>{t('Item')}</span>
      <span className="stock-line-num">{number}</span>
      {truck ? <span className="stock-line-truck-head" /> : null}
      {selling ? <span className="stock-line-truck-head" /> : null}
    </div>
  );
}

interface Pictures {
  name: string;
  imageUrl: string | null;
  moreImageUrls?: string[];
}

/** The item's own pictures, loaded only when it is opened. Nothing shows when it has none. */
export function ItemPictures({ productId }: { productId: string }) {
  const state = useLoad(() => get<Pictures>(`/market/products/${productId}`), [productId]);
  const [viewing, setViewing] = useState(false);
  const p = state.data;
  if (!p?.imageUrl) return null;
  const urls = [p.imageUrl, ...(p.moreImageUrls ?? [])];
  return (
    <>
      <button
        type="button"
        className="stock-line-pic"
        onClick={() => setViewing(true)}
        aria-label={t('Open the pictures of {name}', { name: p.name })}
        data-testid="item-picture"
      >
        <img src={p.imageUrl} alt="" width={132} height={132} decoding="async" />
        {urls.length > 1 ? (
          <span className="product-card-pic-count">+{urls.length - 1}</span>
        ) : null}
      </button>
      {viewing ? (
        <PictureViewer urls={urls} name={p.name} onClose={() => setViewing(false)} />
      ) : null}
    </>
  );
}
