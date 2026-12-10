'use client';
import { type FormEvent, useState } from 'react';
import { AiPrompt } from '../../../components/ai-prompt';
import { EXPENSES_PROMPT } from '../../../lib/ai-prompts';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post } from '../../../lib/api';
import { seoulDate, shortDate, won } from '../../../lib/format';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

interface Expense {
  id: string;
  spentOn: string;
  category: string;
  description: string;
  amount: number;
  paidTo: string | null;
  voided: boolean;
  version: number;
}
interface List {
  items: Expense[];
  total: number;
  byCategory: { category: string; amount: number }[];
}

const CATEGORIES = [
  'Rent',
  'Utilities',
  'Wages',
  'Transport',
  'Packaging',
  'Repairs',
  'Marketing',
  'Other',
];

/** Expenses: the store app's name for ingredient costs, any one-off spending (M4). */
export default function Expenses() {
  const [from, setFrom] = useState(seoulDate().slice(0, 8) + '01');
  const [to, setTo] = useState(seoulDate());
  const state = useLoad(() => get<List>(`/market/expenses?from=${from}&to=${to}`), [from, to]);
  const [f, setF] = useState({
    spentOn: seoulDate(),
    category: 'Rent',
    description: '',
    amount: '',
    paidTo: '',
  });
  const act = useAction();

  async function add(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(() =>
      post('/market/expenses', {
        spentOn: f.spentOn,
        category: f.category,
        description: f.description,
        amount: Number(f.amount),
        paidTo: f.paidTo || undefined,
      }),
    );
    if (ok) {
      setF({ ...f, description: '', amount: '', paidTo: '' });
      void state.reload();
    }
  }

  return (
    <div className="stack">
      <PageHead
        title={t('Expenses')}
        actions={
          <div className="row">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <span>{t('to')}</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        }
      />
      <AiPrompt
        title={t('Let your AI assistant record expenses from receipts')}
        intro={t('Copy this prompt, then give your assistant photos of your receipts and bills.')}
        prompt={EXPENSES_PROMPT}
        testId="ai-expenses"
      />
      <form className="card form" onSubmit={add}>
        <div className="row">
          <label>
            {t('Date')}
            <input
              type="date"
              value={f.spentOn}
              onChange={(e) => setF({ ...f, spentOn: e.target.value })}
              required
            />
          </label>
          <label>
            {t('Category')}
            <input
              list="exp-cats"
              value={f.category}
              onChange={(e) => setF({ ...f, category: e.target.value })}
              required
            />
            <datalist id="exp-cats">
              {CATEGORIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <label>
            {t('Amount (₩)')}
            <input
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
              inputMode="numeric"
              required
            />
            <FieldError fields={act.fields} name="amount" />
          </label>
        </div>
        <div className="row">
          <label style={{ flex: 2 }}>
            {t('What for')}
            <input
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </label>
          <label>
            {t('Paid to')}
            <input value={f.paidTo} onChange={(e) => setF({ ...f, paidTo: e.target.value })} />
          </label>
          <button disabled={act.busy} style={{ alignSelf: 'end' }}>
            {t('Add expense')}
          </button>
        </div>
        <ErrorNote error={act.error} />
      </form>
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('No expenses in these dates.')}
      >
        {(d) => (
          <>
            <div className="grid3">
              <div className="card">
                <div className="muted small">{t('Total')}</div>
                <div className="stat">{won(d.total)}</div>
              </div>
              {d.byCategory.slice(0, 5).map((c) => (
                <div key={c.category} className="card">
                  <div className="muted small">{c.category}</div>
                  <div className="stat" style={{ fontSize: '1.3rem' }}>
                    {won(c.amount)}
                  </div>
                </div>
              ))}
            </div>
            <div className="card">
              <table>
                <thead>
                  <tr>
                    <th>{t('Date')}</th>
                    <th>{t('Category')}</th>
                    <th>{t('What for')}</th>
                    <th className="num">{t('Amount')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((x) => (
                    <tr key={x.id} style={{ opacity: x.voided ? 0.5 : 1 }}>
                      <td>{shortDate(x.spentOn)}</td>
                      <td>{x.category}</td>
                      <td>
                        {x.description}
                        {x.paidTo ? (
                          <div className="muted small">
                            {t('to {paidTo}', { paidTo: x.paidTo })}
                          </div>
                        ) : null}
                      </td>
                      <td
                        className="num"
                        style={{ textDecoration: x.voided ? 'line-through' : undefined }}
                      >
                        {won(x.amount)}
                      </td>
                      <td>
                        <button
                          className="link"
                          onClick={() =>
                            void act
                              .run(() =>
                                patch(
                                  `/market/expenses/${x.id}`,
                                  { voided: !x.voided },
                                  { ifMatch: x.version },
                                ),
                              )
                              .then(() => state.reload())
                          }
                        >
                          {x.voided ? t('Restore') : t('Void')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Loaded>
    </div>
  );
}
