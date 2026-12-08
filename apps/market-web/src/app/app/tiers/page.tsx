'use client';
import { type FormEvent, useState } from 'react';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post } from '../../../lib/api';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

interface Tier {
  id: string;
  name: string;
  discountPercent: number;
  sortOrder: number;
  archived: boolean;
  version: number;
}

/** Custom-named price tiers, like VIP 10% or VVIP 20% (store platform M1). */
export default function Tiers() {
  const state = useLoad(() => get<{ items: Tier[] }>('/market/price-tiers'));
  const [name, setName] = useState('');
  const [pct, setPct] = useState('');
  const act = useAction();

  async function add(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(() =>
      post('/market/price-tiers', { name, discountPercent: Number(pct) }),
    );
    if (ok) {
      setName('');
      setPct('');
      void state.reload();
    }
  }

  return (
    <div className="stack">
      <PageHead
        title={t('Price tiers')}
        sub={t(
          'Name tiers yourself and give each a discount off your base price. Put each store on a tier under Stores; a fixed price per product overrides the discount.',
        )}
      />
      <form className="card form" onSubmit={add}>
        <div className="row">
          <label>
            {t('Tier name')}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('VIP')}
              required
            />
            <FieldError fields={act.fields} name="name" />
          </label>
          <label>
            {t('Discount %')}
            <input
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              inputMode="decimal"
              placeholder="10"
              required
            />
            <FieldError fields={act.fields} name="discountPercent" />
          </label>
          <button disabled={act.busy} style={{ alignSelf: 'end' }}>
            {t('Add tier')}
          </button>
        </div>
        <ErrorNote error={act.error} />
      </form>
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('No tiers yet. Every store pays your base price.')}
      >
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>{t('Tier')}</th>
                  <th className="num">{t('Discount')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.items.map((tier) => (
                  <tr key={tier.id}>
                    <td>
                      {tier.name}{' '}
                      {tier.archived ? <span className="pill grey">{t('Archived')}</span> : null}
                    </td>
                    <td className="num">{tier.discountPercent}%</td>
                    <td>
                      <button
                        className="link"
                        onClick={() =>
                          void act
                            .run(() =>
                              patch(
                                `/market/price-tiers/${tier.id}`,
                                { archived: !tier.archived },
                                { ifMatch: tier.version },
                              ),
                            )
                            .then(() => state.reload())
                        }
                      >
                        {tier.archived ? t('Restore') : t('Archive')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loaded>
    </div>
  );
}
