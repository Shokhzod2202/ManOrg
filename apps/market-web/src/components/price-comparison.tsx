'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from './icons';
import { OnBody } from './on-body';
import { get } from '../lib/api';
import { shortDate, won } from '../lib/format';
import { t } from '../lib/i18n';
import {
  cheaperElsewhere,
  type Compared,
  offerLink,
  type PriceOffer,
} from '../lib/price-comparison';
import { runsStore, useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';

/** What other suppliers ask less for. Ordering never waits for it, nor stops when it fails. */
export function useCheaper(supplierId: string): Map<string, Compared> {
  const { org } = useSession();
  const asks = org?.organization.type === 'contractor' && runsStore(org);
  const state = useLoad(
    async () =>
      asks
        ? (
            await get<{ items: Compared[] }>(
              `/market/price-comparison?supplierId=${supplierId}`,
            ).catch(() => ({ items: [] }))
          ).items
        : [],
    [supplierId, asks],
  );
  return useMemo(() => cheaperElsewhere(state.data ?? [], supplierId), [state.data, supplierId]);
}

/** One supplier's price; a tap opens its order page with the item found. */
function OfferRow({ o, best }: { o: PriceOffer; best: boolean }) {
  return (
    <Link className="price-offer" href={offerLink(o)} data-testid="price-offer">
      <span className="grow">
        <span>{o.supplier.name}</span>
        {o.lastOrderedAt ? (
          <span className="muted small">
            {t('Last order {date}', { date: shortDate(o.lastOrderedAt) })}
          </span>
        ) : null}
      </span>
      <span className={best ? 'best' : undefined}>
        <b>{won(o.pricePerPiece)}</b>
        {o.unit === 'box' && o.unitsPerBox > 1 ? (
          <span className="muted small">{t('{price} a box', { price: won(o.unitPrice) })}</span>
        ) : null}
      </span>
      <Icon name="right" size={16} />
    </Link>
  );
}

export function OfferRows({ c }: { c: Compared }) {
  const best = c.offers[0]!.pricePerPiece;
  const differs = c.offers.some((o) => o.pricePerPiece > best);
  return (
    <div className="price-offers">
      {c.offers.map((o) => (
        <OfferRow key={o.itemId} o={o} best={differs && o.pricePerPiece === best} />
      ))}
    </div>
  );
}

/** Under an item's price while ordering; a tap shows every supplier's price for it. */
export function CheaperNote({ c }: { c: Compared | undefined }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const best = c?.offers[0];
  if (!c || !best) return null;
  return (
    <>
      <button
        type="button"
        className="cheaper-note"
        onClick={() => setOpen(true)}
        data-testid="cheaper-note"
      >
        {t('Cheaper at {name}: {price}', {
          name: best.supplier.name,
          price: won(best.pricePerPiece),
        })}
        <Icon name="down" size={14} />
      </button>
      {open ? (
        <OnBody>
          <div className="sheet-wrap" onClick={() => setOpen(false)} data-testid="cheaper-sheet">
            <div
              className="sheet stack"
              role="dialog"
              aria-modal="true"
              aria-labelledby="cheaper-title"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="grab" aria-hidden />
              <h2 id="cheaper-title" style={{ margin: 0 }}>
                {c.name}
              </h2>
              <span className="muted small">{t('Price per piece')}</span>
              <OfferRows c={c} />
              <button type="button" className="ghost" onClick={() => setOpen(false)}>
                {t('Close')}
              </button>
            </div>
          </div>
        </OnBody>
      ) : null}
    </>
  );
}
