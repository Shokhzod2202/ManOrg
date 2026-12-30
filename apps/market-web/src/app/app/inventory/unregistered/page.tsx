'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { StockStatus } from '../../../../components/pos-badge';
import { Loaded, PageHead } from '../../../../components/ui';
import { get } from '../../../../lib/api';
import { shortDate } from '../../../../lib/format';
import { t } from '../../../../lib/i18n';
import { runsStore, useSession } from '../../../../lib/session';
import { useLoad } from '../../../../lib/use-load';

interface Seen {
  kind: 'manual_order' | 'order' | 'delivery';
  id: string;
  number: number | null;
  supplier: { id: string; name: string };
  date: string;
}
interface Unregistered {
  posName: string | null;
  days: number;
  items: { name: string; barcode: string | null; status: StockStatus; seen: Seen[] }[];
}

const where = (s: Seen) => {
  const vars = { supplier: s.supplier.name, date: shortDate(s.date), n: s.number ?? '' };
  if (s.kind === 'manual_order') return t('{supplier} · order #{n} · {date}', vars);
  return s.kind === 'delivery'
    ? t('{supplier} · delivery {date}', vars)
    : t('{supplier} · order for {date}', vars);
};
const hrefOf = (s: Seen) =>
  s.kind === 'manual_order'
    ? `/app/suppliers/own/${s.supplier.id}/orders/${s.id}`
    : '/app/invoices';

/**
 * Decided 2026-12-30 (owner, issue 209): what suppliers send that the store's POS has not got. The
 * owner registers it there; after the next sync it leaves this list. Nothing is made from here.
 */
export default function UnregisteredProducts() {
  const { org } = useSession();
  const state = useLoad(
    () => get<Unregistered>('/market/stock/unregistered'),
    [org?.organization.id],
  );
  const [copied, setCopied] = useState(false);
  const pos = state.data?.posName;

  const copy = async (d: Unregistered) => {
    try {
      await navigator.clipboard.writeText(
        d.items.map((i) => `${i.name}\t${i.barcode ?? ''}`).join('\n'),
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Blocked clipboard: the list is on the screen to copy by hand.
    }
  };

  return (
    <div className="stack">
      <PageHead
        title={pos ? t('Not in {pos}', { pos }) : t('Not among your products')}
        sub={
          pos
            ? t('Register these in {pos}. They leave this list after the next sync.', { pos })
            : t('Suppliers sent these, and they are not among your products.')
        }
      />
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={
          pos
            ? t('Everything your suppliers send is registered in {pos}.', { pos })
            : t('Everything your suppliers send is among your products.')
        }
      >
        {(d) => (
          <>
            <div className="row between">
              <span className="muted small">
                {t('{n} from the last {days} days and what is coming', {
                  n: d.items.length,
                  days: d.days,
                })}
              </span>
              <button type="button" className="ghost" onClick={() => void copy(d)}>
                {copied ? t('Copied ✓') : t('Copy list')}
              </button>
            </div>
            <div className="list">
              {d.items.map((i) => {
                const last = i.seen[0];
                return (
                  <div
                    key={i.barcode ?? i.name}
                    className="list-row"
                    data-testid="unregistered-item"
                  >
                    <span className="grow">
                      <b>{i.name}</b>
                      <span className="muted small" style={{ display: 'block' }}>
                        {i.barcode ?? t('No barcode')}
                      </span>
                      {last ? (
                        <span className="small" style={{ display: 'block' }}>
                          {runsStore(org) ? (
                            <Link href={hrefOf(last)}>{where(last)}</Link>
                          ) : (
                            where(last)
                          )}
                          {i.seen.length > 1 ? (
                            <span className="muted">
                              {' '}
                              {t('and {n} more', { n: i.seen.length - 1 })}
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Loaded>
    </div>
  );
}
