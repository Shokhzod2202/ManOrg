'use client';
import { won } from '../lib/format';
import { t } from '../lib/i18n';
import type { Card } from '../lib/types';

/** A product the client can tap to add (menu items, new products, app-only sales). */
export function ProductTile({
  card,
  onAdd,
  busy,
}: {
  card: Card;
  onAdd?: (c: Card) => void;
  busy?: boolean;
}) {
  const body = (
    <>
      {card.imageUrl ? (
        <img src={card.imageUrl} alt="" loading="lazy" />
      ) : (
        <span className="ph" aria-hidden="true" />
      )}
      <span>{card.name}</span>
      {card.pack ? <span className="muted small">{card.pack}</span> : null}
      <span className="price">
        {won(card.price)}
        {card.was ? <span className="was">{won(card.was)}</span> : null}
      </span>
      {card.priceSource === 'app' ? <span className="pill ok">{t('App price')}</span> : null}
      {card.priceSource === 'member' ? <span className="pill ok">{t('Member price')}</span> : null}
    </>
  );
  if (!onAdd) return <div className="menu-card">{body}</div>;
  return (
    <button
      type="button"
      className="menu-card"
      onClick={() => onAdd(card)}
      disabled={busy}
      aria-label={t('Add {name}', { name: card.name })}
      data-testid="menu-item"
    >
      {body}
    </button>
  );
}

export function Thumb({ url }: { url?: string | null }) {
  return url ? <img src={url} alt="" loading="lazy" /> : <span className="ph" aria-hidden="true" />;
}
