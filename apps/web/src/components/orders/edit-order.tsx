'use client';

import { useState } from 'react';
import { type ApiError, put, type Schemas } from '../../lib/api';
import { t } from '../../lib/i18n';
import { confirmAction } from '../confirm';
import { Select } from '../select';
import { ErrorBox } from '../ui';

type Order = Schemas['Order'];
type Product = Schemas['Product'];

/** The provider admin's direct correction; audited on the server, and the contractor is told. */
export function EditOrder({
  order,
  products,
  onDone,
}: {
  order: Order;
  products: Product[];
  onDone: () => void;
}) {
  const [qty, setQty] = useState<Record<string, number>>(
    Object.fromEntries(order.lines.map((l) => [l.productId, l.quantity])),
  );
  const [add, setAdd] = useState('');
  const [err, setErr] = useState<ApiError | null>(null);
  const names = new Map([
    ...products.map((p) => [p.id, p.name] as const),
    ...order.lines.map((l) => [l.productId, l.productName] as const),
  ]);

  async function save() {
    setErr(null);
    try {
      const lines = Object.entries(qty)
        .filter(([, q]) => q > 0)
        .map(([productId, quantity]) => ({ productId, quantity }));
      if (
        !lines.length &&
        !(await confirmAction(t('No products left: this cancels the order. Continue?')))
      )
        return;
      await put(`/orders/${order.id}/lines`, { lines }, { ifMatch: order.version });
      onDone();
    } catch (e) {
      setErr(e as ApiError);
    }
  }

  return (
    <section className="card">
      <h2>{t('Correct {name}', { name: order.contractor.name })}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t('Set 0 to remove a product. The contractor is notified and the change is recorded.')}
      </p>
      <ErrorBox error={err} />
      {Object.keys(qty).map((id) => (
        <label key={id} className="row between">
          <span>{names.get(id) ?? t('Product')}</span>
          <input
            className="input qty"
            type="number"
            min={0}
            inputMode="numeric"
            value={qty[id] ?? 0}
            onChange={(e) => setQty({ ...qty, [id]: Math.max(0, Number(e.target.value)) })}
          />
        </label>
      ))}
      <div className="row wrap">
        <Select
          className="input"
          value={add}
          onChange={(e) => setAdd(e.target.value)}
          aria-label={t('Add a product')}
        >
          <option value="">{t('Add a product…')}</option>
          {products
            .filter((p) => p.available && !(p.id in qty))
            .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </Select>
        <button
          className="btn ghost"
          disabled={!add}
          onClick={() => {
            setQty({ ...qty, [add]: 1 });
            setAdd('');
          }}
        >
          {t('Add')}
        </button>
      </div>
      <div className="row">
        <button className="btn" onClick={save}>
          {t('Save correction')}
        </button>
        <button className="btn ghost" onClick={onDone}>
          {t('Cancel')}
        </button>
      </div>
    </section>
  );
}
