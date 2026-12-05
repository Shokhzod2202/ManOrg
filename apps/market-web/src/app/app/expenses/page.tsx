'use client';
import { type FormEvent, useState } from 'react';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post } from '../../../lib/api';
import { seoulDate, shortDate, won } from '../../../lib/format';
import { useAction, useLoad } from '../../../lib/use-load';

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
        title="Expenses"
        sub="What the business spent. Voided expenses stay listed but leave the totals."
        actions={
          <div className="row">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <span>to</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        }
      />
      <form className="card form" onSubmit={add}>
        <div className="row">
          <label>
            Date
            <input
              type="date"
              value={f.spentOn}
              onChange={(e) => setF({ ...f, spentOn: e.target.value })}
              required
            />
          </label>
          <label>
            Category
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
            Amount (₩)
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
            What for
            <input
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </label>
          <label>
            Paid to
            <input value={f.paidTo} onChange={(e) => setF({ ...f, paidTo: e.target.value })} />
          </label>
          <button disabled={act.busy} style={{ alignSelf: 'end' }}>
            Add expense
          </button>
        </div>
        <ErrorNote error={act.error} />
      </form>
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty="No expenses in these dates.">
        {(d) => (
          <>
            <div className="grid3">
              <div className="card">
                <div className="muted small">Total</div>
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
                    <th>Date</th>
                    <th>Category</th>
                    <th>What for</th>
                    <th className="num">Amount</th>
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
                        {x.paidTo ? <div className="muted small">to {x.paidTo}</div> : null}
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
                          {x.voided ? 'Restore' : 'Void'}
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
