'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog } from './confirm-dialog';
import { Avatar } from './settings-sections';
import { ErrorNote, Loaded } from './ui';
import { get, patch, post } from '../lib/api';
import { t } from '../lib/i18n';
import { matchesSearch } from '../lib/search';
import { useAction, useLoad } from '../lib/use-load';

/**
 * Decided 2026-12-22 (owner): a store makes a Manual supplier public; other stores find it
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
  storeCount: number;
  addedAs: string | null;
}

interface Listed {
  id: string;
  name: string;
  logoUrl: string | null;
  address: string | null;
  description: string | null;
  itemCount: number;
  storeCount: number;
}
type Entry = { kind: 'distributor'; s: Listed } | { kind: 'shared'; s: Shared };

/** Every page of a list, so nothing public is left out. */
async function all<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;
  do {
    const page: { items: T[]; nextCursor?: string | null } = await get(
      `${path}?limit=100${cursor ? `&cursor=${cursor}` : ''}`,
    );
    items.push(...page.items);
    cursor = page.nextCursor ?? null;
  } while (cursor);
  return items;
}

/** Cards drawn at a time; Show more adds as many again. */
const STEP = 40;

/**
 * Decided 2026-12-29 (owner): every public supplier shows here at once, distributors on Haydar and
 * Manual suppliers other stores share, as one list: the most products first, then the most stores.
 * Typing only narrows it.
 */
export function PublicSuppliers({
  links,
  shared,
  onAsked,
}: {
  /** This store's own requests and suppliers, by the distributor's id. */
  links: Map<string, 'pending' | 'approved'>;
  /** Store admins also see Manual suppliers shared by other stores. */
  shared: boolean;
  onAsked: () => void;
}) {
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(STEP);
  const state = useLoad(async () => {
    const [listed, manual] = await Promise.all([
      all<Listed>('/market/directory'),
      shared ? all<Shared>('/market/public-suppliers') : Promise.resolve<Shared[]>([]),
    ]);
    const entries: Entry[] = [
      ...listed.map((s) => ({ kind: 'distributor' as const, s })),
      ...manual.map((s) => ({ kind: 'shared' as const, s })),
    ];
    return entries.sort(
      (a, b) =>
        b.s.itemCount - a.s.itemCount ||
        b.s.storeCount - a.s.storeCount ||
        a.s.name.localeCompare(b.s.name),
    );
  }, [shared]);
  const act = useAction();
  const router = useRouter();
  const found = (state.data ?? []).filter((e) => matchesSearch(q, [e.s.name]));

  return (
    <section className="stack" data-testid="public-suppliers">
      <h2 style={{ marginTop: '1rem' }}>{t('Find a distributor')}</h2>
      <input
        type="search"
        placeholder={t('Search by name')}
        aria-label={t('Search by name')}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setShown(STEP);
        }}
      />
      <ErrorNote error={act.error} />
      <Loaded
        state={state}
        isEmpty={() => !found.length}
        empty={q.trim() ? t('No listed distributors match.') : t('No public suppliers yet.')}
      >
        {() => (
          <div className="grid2">
            {found.slice(0, shown).map((e) => (
              <div key={e.s.id} className="card stack" data-testid="public-supplier">
                <span className="row" style={{ gap: 10 }}>
                  <Avatar name={e.s.name} url={e.s.logoUrl} size={40} />
                  <span className="stack" style={{ gap: 2 }}>
                    <h3>{e.s.name}</h3>
                    <span className="muted small">
                      {t('{n} products', { n: e.s.itemCount })} ·{' '}
                      {t('{n} stores', { n: e.s.storeCount })}
                    </span>
                  </span>
                </span>
                {e.kind === 'distributor' ? (
                  <>
                    {e.s.address ? <span className="muted small">{e.s.address}</span> : null}
                    {e.s.description ? <p className="small">{e.s.description}</p> : null}
                    {links.has(e.s.id) ? (
                      <span className={`pill ${links.get(e.s.id) === 'pending' ? 'warn' : ''}`}>
                        {links.get(e.s.id) === 'pending'
                          ? t('Waiting for approval')
                          : t('Already linked')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={act.busy}
                        onClick={() =>
                          void act
                            .run(() => post(`/organizations/${e.s.id}/applications`))
                            .then((r) => {
                              if (r) onAsked();
                            })
                        }
                      >
                        {t('Ask to buy from them')}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <span className="muted small">
                      {[t('Shared by {store}', { store: e.s.sharedBy }), e.s.phone]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {e.s.note ? <p className="small">{e.s.note}</p> : null}
                    {e.s.addedAs ? (
                      <Link className="btn ghost" href={`/app/suppliers/own/${e.s.addedAs}/order`}>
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
                                `/market/public-suppliers/${e.s.id}/add`,
                              ),
                            )
                            .then((r) => {
                              if (r)
                                router.push(
                                  `/app/suppliers/own/${r.customSupplierId}?added=${r.items}`,
                                );
                            })
                        }
                      >
                        {t('Add to my suppliers')}
                      </button>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </Loaded>
      {found.length > shown ? (
        <button type="button" className="ghost" onClick={() => setShown(shown + STEP)}>
          {t('Show more')}
        </button>
      ) : null}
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
