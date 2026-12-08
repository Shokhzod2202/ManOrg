'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { SiteBrand } from '../../components/top-bar';
import { ErrorNote } from '../../components/ui';
import { ApiError, get, post } from '../../lib/api';
import { nextQuery } from '../../lib/next-page';
import { useSession } from '../../lib/session';
import { useAction } from '../../lib/use-load';
import { t } from '../../lib/i18n';

interface Supplier {
  id: string;
  name: string;
  typeLabel: string;
  address: string | null;
  phone: string | null;
  contactEmail: string | null;
  description: string | null;
  products: number;
}

interface Connected {
  status: 'pending' | 'approved';
  alreadySent: boolean;
  supplier: { id: string; name: string };
}

/**
 * Decided 2026-12-07 (owner): the page behind a distributor's join link. It shows the distributor
 * and a Connect button, which sends the store's request; the distributor accepts it. Someone
 * without an account signs up (or in) first and comes back here, where the request is sent by
 * itself; nobody has to open the link a second time.
 */
function Connect() {
  const params = useSearchParams();
  const router = useRouter();
  const to = params.get('to') ?? '';
  const key = params.get('key') ?? '';
  const auto = params.get('auto') === '1';
  const { me, ready, orgs, chooseOrg } = useSession();
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [missing, setMissing] = useState(false);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [done, setDone] = useState<Connected | null>(null);
  const act = useAction();
  const tried = useRef(false);

  // After sign-up or sign-in the person comes back here with auto=1.
  const back = `/connect?to=${encodeURIComponent(to)}&key=${encodeURIComponent(key)}&auto=1`;
  const stores = orgs.filter((m) => m.organization.type === 'contractor' && m.role === 'admin');
  const staffOnly = orgs.some((m) => m.organization.type === 'contractor' && m.role !== 'admin');
  const chosen = stores.find((m) => m.organization.id === storeId) ?? stores[0] ?? null;

  useEffect(() => {
    if (!to || !key) {
      setMissing(true);
      return;
    }
    get<{ supplier: Supplier }>(`/public/store-join/${to}/${key}`, { org: null })
      .then((r) => setSupplier(r.supplier))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setMissing(true);
        else
          act.setError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
      });
  }, [to, key]);

  const connect = async (id: string) => {
    const r = await act.run(() =>
      post<Connected>(`/market/join/${to}/${key}`, undefined, { org: id }),
    );
    if (r) {
      chooseOrg(id);
      setDone(r);
    }
  };

  // Back from sign-up or sign-in with one store: connect without another tap.
  useEffect(() => {
    if (!auto || tried.current || !ready || !me || !supplier || done) return;
    if (stores.length !== 1) return;
    tried.current = true;
    void connect(stores[0]!.organization.id);
  }, [auto, ready, me, supplier, done, stores.length]);

  if (missing)
    return (
      <Shell>
        <h2>{t('This link does not work')}</h2>
        <p className="muted">
          {t(
            'It may be old or turned off. Ask the distributor for a new link, or find them in the directory after you sign in.',
          )}
        </p>
        <Link className="btn" href="/">
          {t('Go to Haydar Store')}
        </Link>
      </Shell>
    );
  if (!supplier || !ready)
    return (
      <Shell>
        <div className="empty">{t('Loading…')}</div>
        <ErrorNote error={act.error} />
      </Shell>
    );

  return (
    <Shell>
      <div className="stack" data-testid="connect-supplier">
        <span className="muted small">
          {t('{typeLabel} · invites your store', { typeLabel: supplier.typeLabel })}
        </span>
        <h2 style={{ margin: 0 }}>{supplier.name}</h2>
        {supplier.description ? <p style={{ margin: 0 }}>{supplier.description}</p> : null}
        <div className="small stack" style={{ gap: 2 }}>
          {supplier.address ? <span>{supplier.address}</span> : null}
          {supplier.phone ? <span>{supplier.phone}</span> : null}
          {supplier.contactEmail ? <span>{supplier.contactEmail}</span> : null}
          {supplier.products ? (
            <span className="muted">
              {supplier.products} {supplier.products === 1 ? 'product' : 'products'} {t('to order')}
            </span>
          ) : null}
        </div>
      </div>

      {done ? (
        <div className="stack" data-testid="connected">
          <div className="notice">
            {done.status === 'approved'
              ? t('Your store already orders from {name}.', { name: done.supplier.name })
              : done.alreadySent
                ? t('Your request is waiting for {name} to accept.', { name: done.supplier.name })
                : t('Sent. {name} accepts your store, then you can order. You will get a notice.', {
                    name: done.supplier.name,
                  })}
          </div>
          {done.status === 'approved' ? (
            <button
              type="button"
              onClick={() => router.push(`/app/distributors/${done.supplier.id}`)}
            >
              {t('Open {name}', { name: done.supplier.name })}
            </button>
          ) : null}
          <Link className="btn ghost" href="/app">
            {t('Go to Today')}
          </Link>
        </div>
      ) : !me ? (
        <div className="stack">
          <p className="muted small" style={{ margin: 0 }}>
            {t('Create your store’s account, or sign in. Your request is sent right after.')}
          </p>
          <Link
            className="btn"
            href={`/signup?type=contractor${nextQuery(back, '&')}`}
            data-testid="connect-signup"
          >
            {t('Create a store account')}
          </Link>
          <Link className="btn ghost" href={`/login${nextQuery(back)}`} data-testid="connect-login">
            {t('I have an account · Sign in')}
          </Link>
        </div>
      ) : chosen ? (
        <div className="stack">
          {stores.length > 1 ? (
            <label>
              {t('Which store?')}
              <select
                value={chosen.organization.id}
                onChange={(e) => setStoreId(e.target.value)}
                data-testid="connect-store"
              >
                {stores.map((m) => (
                  <option key={m.organization.id} value={m.organization.id}>
                    {m.organization.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <button
            type="button"
            disabled={act.busy}
            onClick={() => void connect(chosen.organization.id)}
            data-testid="connect"
          >
            {act.busy
              ? t(t('Connecting…'))
              : t('Connect {name}', { name: chosen.organization.name })}
          </button>
          <ErrorNote error={act.error} />
        </div>
      ) : (
        <div className="stack">
          <p className="muted small" style={{ margin: 0 }}>
            {staffOnly
              ? t(
                  'Only a store’s admin can connect it. Send this link to your store’s admin, or create your own store.',
                )
              : t('This link is for stores. Create your store to connect it.')}
          </p>
          <Link className="btn" href={`/signup?type=contractor${nextQuery(back, '&')}`}>
            {t('Create a store')}
          </Link>
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <div className="card form">
        <SiteBrand />
        {children}
      </div>
    </div>
  );
}

export default function ConnectPage() {
  return (
    <Suspense>
      <Connect />
    </Suspense>
  );
}
