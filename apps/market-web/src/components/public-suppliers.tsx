'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog } from './confirm-dialog';
import { Avatar } from './settings-sections';
import { ErrorNote } from './ui';
import { get, patch, post } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

/**
 * Decided 2026-12-22 (owner): a store makes a Manual supplier public; other stores find it by name
 * under Find suppliers and add their own copy (name, phone, note and items, never prices).
 */
interface Shared {
  id: string;
  name: string;
  logoUrl: string | null;
  phone: string | null;
  note: string | null;
  sharedBy: string;
  itemCount: number;
  addedAs: string | null;
}

/** Search results on Find suppliers, for the words typed there (two letters or more). */
export function SharedSuppliers({ query }: { query: string }) {
  const q = query.trim();
  const found = useLoad(
    () =>
      q.length >= 2
        ? get<{ items: Shared[] }>(`/market/public-suppliers?q=${encodeURIComponent(q)}`)
        : Promise.resolve({ items: [] as Shared[] }),
    [q],
  );
  const act = useAction();
  const router = useRouter();
  const items = found.data?.items ?? [];
  if (q.length < 2 || !items.length) return null;
  return (
    <section className="stack" data-testid="shared-suppliers">
      <h2 style={{ marginTop: '1rem' }}>{t('Manual suppliers shared by other stores')}</h2>
      <ErrorNote error={act.error} />
      <div className="grid2">
        {items.map((s) => (
          <div key={s.id} className="card stack" data-testid="shared-supplier">
            <span className="row" style={{ gap: 10 }}>
              <Avatar name={s.name} url={s.logoUrl} size={40} />
              <h3>{s.name}</h3>
            </span>
            <span className="muted small">
              {[
                t('Shared by {store}', { store: s.sharedBy }),
                t('{n} items', { n: s.itemCount }),
                s.phone,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {s.note ? <p className="small">{s.note}</p> : null}
            {s.addedAs ? (
              <Link className="btn ghost" href={`/app/suppliers/own/${s.addedAs}/order`}>
                {t('Already in your suppliers')}
              </Link>
            ) : (
              <button
                type="button"
                disabled={act.busy}
                onClick={() =>
                  void act
                    .run(() =>
                      post<{ customSupplierId: string; items: number }>(
                        `/market/public-suppliers/${s.id}/add`,
                      ),
                    )
                    .then((r) => {
                      if (r)
                        router.push(`/app/suppliers/own/${r.customSupplierId}?added=${r.items}`);
                    })
                }
              >
                {t('Add to my suppliers')}
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/** The owner's switch on a Manual supplier's page. Turning it on asks first. */
export function ShareSupplier({
  supplier,
  onChanged,
}: {
  supplier: { id: string; name: string; public: boolean; version: number };
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const act = useAction();
  const set = (on: boolean) =>
    act
      .run(() =>
        patch(
          `/market/custom-suppliers/${supplier.id}`,
          { public: on },
          { ifMatch: supplier.version },
        ),
      )
      .then((r) => {
        setAsking(false);
        if (r) onChanged();
      });
  return (
    <section className="card stack" data-testid="share-supplier">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{t('Share with other stores')}</h2>
        {supplier.public ? <span className="pill">{t('Public')}</span> : null}
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        {supplier.public
          ? t(
              'Other stores can find {name} by name and add a copy. Prices and orders stay private.',
              {
                name: supplier.name,
              },
            )
          : t(
              'Let your other store or a friend find this supplier by name and set it up in one tap.',
            )}
      </p>
      <ErrorNote error={act.error} />
      <button
        type="button"
        className={supplier.public ? 'ghost small-btn' : 'small-btn'}
        disabled={act.busy}
        data-testid="share-toggle"
        onClick={() => (supplier.public ? void set(false) : setAsking(true))}
      >
        {supplier.public ? t('Stop sharing') : t('Make public')}
      </button>
      {asking ? (
        <ConfirmDialog
          title={t('Make {name} public?', { name: supplier.name })}
          line={t(
            'Other stores can find it by name and add a copy of its name, phone, note and items.',
          )}
          detail={t(
            'Prices and orders are never shared. You can stop sharing any time; copies already added stay with those stores.',
          )}
          confirmLabel={t('Make public')}
          busy={act.busy}
          onConfirm={() => void set(true)}
          onCancel={() => setAsking(false)}
        />
      ) : null}
    </section>
  );
}
