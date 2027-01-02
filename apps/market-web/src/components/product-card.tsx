'use client';
import { type ReactNode, useState } from 'react';
import { PictureViewer } from './picture-viewer';
import { HalalPill } from './ui';
import { Icon } from './icons';
import { shortDate, won } from '../lib/format';
import { t } from '../lib/i18n';

/** What a catalog card shows; every field but the name may be missing. */
export interface CardProduct {
  name: string;
  /** Decided 2026-12-29 (issue 164): the store's own name, when `name` is the supplier's. */
  ownName?: string | null;
  productCode?: string | null;
  packQuantity?: number | null;
  packUnit?: string | null;
  /** Decided 2026-12-08 (owner): packs in one case or box. */
  caseQuantity?: number | null;
  halalStatus?: string;
  halalCertUntil?: string | null;
  expiryDate?: string | null;
  imageUrl?: string | null;
  /** Decided 2026-12-14: the small copy the grid shows. The original stays in imageUrl. */
  thumbnailUrl?: string | null;
  /** Decided 2026-12-10 (owner): the other pictures, seen when the picture is opened. */
  moreImageUrls?: string[];
  /** Small copies of the other pictures, in the same order. Null where no copy exists. */
  moreThumbnailUrls?: (string | null)[];
  available?: boolean;
  hidden?: boolean;
  sale?: { salePrice: number; until: string | null } | null;
  /** Decided 2026-12-08 (owner): the product's category, if it has one. */
  type?: { id: string; name: string } | null;
}

/**
 * Decided 2026-12-08 (owner): a product in a catalog looks like the suppliers' own price lists:
 * picture on the left; code, name, weight, price, sale and expiry on the right. A line whose
 * information is missing is left out, never shown empty.
 *
 * `price` is what this viewer pays (or the seller's price); `was` is the real price before a sale
 * or a tier discount, shown struck through beside it (UX rule 6, contrast: only real figures).
 */
export function ProductCard({
  p,
  price,
  prices,
  was,
  children,
  side,
  testId,
  number,
  warn,
  actionsInTags = false,
  afterPrice,
}: {
  /** Decided 2027-01-01 (owner): a short line under the price, e.g. a cheaper supplier. */
  afterPrice?: ReactNode;
  /** The buttons sit at the right end of the flags' line instead of a line of their own. */
  actionsInTags?: boolean;
  /** Decided 2026-12-09 (owner): a warning on the seller's own list, e.g. "No barcode". */
  warn?: string;
  p: CardProduct;
  /** Decided 2026-12-08 (owner): the product's place in the list, shown as "1." before its name. */
  number?: number;
  price: number | null | undefined;
  /** Decided 2026-12-29 (issue 163): prices with their own names, shown in place of `price`. */
  prices?: { label: string; price: number }[];
  was?: number | null;
  children?: ReactNode;
  /** Decided 2026-12-08 (owner): shown under the picture (the box or item switch). */
  side?: ReactNode;
  testId?: string;
}) {
  const weight = p.packQuantity ? `${p.packQuantity} ${p.packUnit ?? ''}`.trim() : null;
  // "12 × 630 g", or just how many when the pack size is not given.
  const box = p.caseQuantity
    ? weight
      ? `${p.caseQuantity} × ${weight}`
      : String(p.caseQuantity)
    : null;
  const onSale = !!p.sale;
  const [viewing, setViewing] = useState(false);
  const pictures = p.imageUrl ? [p.imageUrl, ...(p.moreImageUrls ?? [])] : [];
  const previews = pictures.map((url, i) => {
    if (i === 0) return p.thumbnailUrl || url;
    return p.moreThumbnailUrls?.[i - 1] || url;
  });
  const gridSrc = previews[0] ?? '';
  const struck = was != null && price != null && was > price ? was : null;
  return (
    <article className={`product-card${p.available === false ? ' off' : ''}`} data-testid={testId}>
      <div className="product-card-side">
        {p.imageUrl ? (
          <button
            type="button"
            className="product-card-pic product-card-pic-open"
            onClick={(e) => {
              e.stopPropagation();
              setViewing(true);
            }}
            aria-label={t('Open the pictures of {name}', { name: p.name })}
            data-testid="picture-open"
          >
            <img
              src={gridSrc}
              alt=""
              loading="lazy"
              decoding="async"
              width={104}
              height={120}
              data-testid="product-photo"
            />
            {pictures.length > 1 ? (
              <span className="product-card-pic-count">+{pictures.length - 1}</span>
            ) : null}
          </button>
        ) : (
          <div className="product-card-pic">
            <span className="product-card-nopic" aria-hidden>
              <Icon name="stock" size={28} />
            </span>
          </div>
        )}
        {viewing ? (
          <PictureViewer
            urls={pictures}
            thumbs={previews}
            name={p.name}
            onClose={() => setViewing(false)}
          />
        ) : null}
        {side}
      </div>
      <div className="product-card-body">
        {onSale ? (
          <span className="sale-badge" aria-label={t('On sale')}>
            {t('SALE')}
          </span>
        ) : null}
        {p.productCode ? (
          <span className="product-card-code">
            {t('Product code: {code}', { code: p.productCode })}
          </span>
        ) : null}
        <b className="product-card-name">
          {number ? <span className="product-card-no">{number}.</span> : null}
          {p.name}
        </b>
        {p.ownName && p.ownName !== p.name ? (
          <span className="product-card-cat">{t('Your name: {name}', { name: p.ownName })}</span>
        ) : null}
        {p.type ? <span className="product-card-cat">{p.type.name}</span> : null}
        {weight ? <span>{t('Weight: {weight}', { weight })}</span> : null}
        {box ? <span data-testid="case">{t('Box: {box}', { box })}</span> : null}
        {prices?.map((x) => (
          <span className="product-card-price" key={x.label}>
            {x.label} <b>{won(x.price)}</b>
          </span>
        ))}
        {price != null && !prices ? (
          <span className="product-card-price">
            {t('Price:')}{' '}
            {struck != null ? (
              <>
                <s>{won(struck)}</s>{' '}
                <b className={onSale ? 'sale-price' : undefined}>{won(price)}</b>
              </>
            ) : (
              <b>{won(price)}</b>
            )}
          </span>
        ) : null}
        {afterPrice}
        {p.sale?.until ? (
          <span className="sale-note">
            {t('Sale until {date}', { date: shortDate(p.sale.until) })}
          </span>
        ) : null}
        {p.expiryDate ? (
          <span className="expiry-note">
            {t('Expiry date: {date}', { date: shortDate(p.expiryDate) })}
          </span>
        ) : null}
        <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {p.halalStatus && p.halalStatus !== 'unknown' ? (
            <HalalPill status={p.halalStatus} />
          ) : null}
          {warn ? (
            <span className="pill bad" data-testid="card-warn">
              {warn}
            </span>
          ) : null}
          {p.hidden ? <span className="pill grey">{t('Hidden')}</span> : null}
          {p.available === false ? <span className="pill warn">{t('Unavailable')}</span> : null}
          {/* Decided 2026-12-11 (owner): on the seller's list, Edit sits on the line of the
              flags, at its right end, instead of taking a line of its own. */}
          {children && actionsInTags ? (
            <span className="product-card-actions inline">{children}</span>
          ) : null}
        </span>
        {children && !actionsInTags ? <div className="product-card-actions">{children}</div> : null}
      </div>
    </article>
  );
}
