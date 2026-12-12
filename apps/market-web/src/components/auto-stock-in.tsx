'use client';
import { get, put } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';
import { Switch } from './settings-sections';
import { ErrorNote } from './ui';

/**
 * Auto Stock In. Decided 2026-12-11 (owner): a store can have deliveries it accepts put into
 * stock by themselves, at its items with the same barcodes. Decided 2026-12-12 (owner): it is
 * called Auto Stock In, an approved correction moves that stock to the corrected amounts, and the
 * switch is in Organization management as well as on the Stock page. Off until a store admin
 * turns it on (its consent); the server checks the admin and audits the change.
 */
export function AutoStockInSection() {
  const state = useLoad(() => get<{ autoReceiveDeliveries: boolean }>('/market/stock/settings'));
  const act = useAction();
  const on = state.data?.autoReceiveDeliveries ?? false;
  return (
    <div className="card stack" data-testid="auto-receive">
      <Switch
        label={t('Auto Stock In')}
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
      />
      <ErrorNote error={act.error} />
    </div>
  );
}
