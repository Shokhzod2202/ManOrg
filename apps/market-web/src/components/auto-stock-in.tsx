'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { get, put } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';
import { ErrorNote } from './ui';

/**
 * Decided 2026-12-13 (owner, #53): a switch card with the title on its own line, a short
 * description under it and the switch on the right, vertically centred. The plain `Switch` in
 * settings-sections runs the description into the title, so Auto Stock In uses this one.
 */
export function SwitchCard({
  title,
  sub,
  checked,
  disabled,
  onChange,
  testId,
  children,
}: {
  title: string;
  sub: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  testId?: string;
  children?: ReactNode;
}) {
  return (
    <div className="card switch-card" data-testid={testId}>
      <label className="switch-card-row">
        <span className="switch-card-text">
          <strong>{title}</strong>
          <span className="muted small">{sub}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label={title}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
      </label>
      {children}
    </div>
  );
}

/**
 * Auto Stock In for all suppliers. Decided 2026-12-11 (owner): a store can have deliveries it
 * accepts put into stock by themselves, at its items with the same barcodes. Decided 2026-12-12
 * (owner): it is called Auto Stock In, and an approved correction moves that stock to the corrected
 * amounts. Decided 2026-12-13 (owner, #53): it is no longer on the Stock page; it stays in
 * Organization management as "Auto Stock In for all suppliers", with a link to switch it per
 * supplier. Off until a store admin turns it on (its consent); the server checks the admin and
 * audits the change.
 */
export function AutoStockInSection() {
  const state = useLoad(() => get<{ autoReceiveDeliveries: boolean }>('/market/stock/settings'));
  const act = useAction();
  const on = state.data?.autoReceiveDeliveries ?? false;
  return (
    <SwitchCard
      testId="auto-receive"
      title={t('Auto Stock In for all suppliers')}
      sub={t(
        'Every delivery you accept goes into stock by itself, and an approved correction changes the stock to the corrected amounts. Each item goes to your item with the same barcode, or the one you chose last time. If one has no match, you are asked to choose.',
      )}
      checked={on}
      disabled={act.busy || !state.data}
      onChange={async (next) => {
        const r = await act.run(() =>
          put<{ autoReceiveDeliveries: boolean }>('/market/stock/settings', {
            autoReceiveDeliveries: next,
          }),
        );
        if (r) state.setData({ ...state.data!, autoReceiveDeliveries: r.autoReceiveDeliveries });
      }}
    >
      <Link className="small" href="/app/distributors" data-testid="auto-receive-per-supplier">
        {t('Or turn it on for each supplier in Suppliers')}
      </Link>
      <ErrorNote error={act.error} />
    </SwitchCard>
  );
}

/** One linked supplier's switch, saved with PUT /market/stock/suppliers/{id}/auto-stock-in. */
export function useSupplierAutoStockIn(supplierId: string, initial: boolean) {
  const [on, setOn] = useState(initial);
  const act = useAction();
  const set = async (next: boolean) => {
    setOn(next);
    const r = await act.run(() =>
      put<{ autoStockIn: boolean }>(`/market/stock/suppliers/${supplierId}/auto-stock-in`, {
        on: next,
      }),
    );
    setOn(r ? r.autoStockIn : !next);
  };
  return { on, set, act };
}

/**
 * Decided 2026-12-13 (owner, #53): Auto Stock In for one supplier, near the top of its page. A
 * delivery from this supplier goes into stock by itself once it is accepted; other suppliers are
 * not changed. Off at first. Store admins change it; others see whether it is on.
 */
export function SupplierAutoStockIn({
  supplierId,
  initial,
  admin,
}: {
  supplierId: string;
  initial: boolean;
  admin: boolean;
}) {
  const s = useSupplierAutoStockIn(supplierId, initial);
  return (
    <SwitchCard
      testId="supplier-auto-stock-in"
      title={t('Auto Stock In')}
      sub={t('Deliveries from this supplier go into stock by themselves.')}
      checked={s.on}
      disabled={!admin || s.act.busy}
      onChange={(next) => void s.set(next)}
    >
      <ErrorNote error={s.act.error} />
    </SwitchCard>
  );
}

/**
 * Decided 2026-12-13 (owner, #53): a quick Auto Stock In switch beside a supplier's row or card.
 * It sits outside the row's link and stops the click, so turning it never opens the supplier.
 */
export function QuickAutoStockIn({
  name,
  checked,
  disabled,
  onChange,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label
      className="quick-switch"
      data-testid="quick-auto-stock-in"
      onClick={(e) => e.stopPropagation()}
    >
      <span>{t('Auto Stock In')}</span>
      <input
        type="checkbox"
        role="switch"
        aria-label={t('Auto Stock In for {name}', { name })}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
