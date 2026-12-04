'use client';
import { type FormEvent, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../components/ui';
import { get, put } from '../../lib/api';
import { won } from '../../lib/format';
import { useAction, useLoad } from '../../lib/use-load';

interface Plan {
  id: string;
  code: string;
  name: string;
  priceMonthly: number;
  features: string[];
  active: boolean;
}

export default function Plans() {
  const state = useLoad(() => get<{ items: Plan[] }>('/platform-admin/plans', { org: null }));
  const [f, setF] = useState({ code: '', name: '', price: '', features: '' });
  const act = useAction();
  async function save(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(() =>
      put(
        `/platform-admin/plans/${encodeURIComponent(f.code)}`,
        {
          name: f.name,
          priceMonthly: Number(f.price || 0),
          features: f.features
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean),
        },
        { org: null },
      ),
    );
    if (ok) {
      setF({ code: '', name: '', price: '', features: '' });
      void state.reload();
    }
  }
  return (
    <div className="stack">
      <PageHead
        title="Plans"
        sub="Every organization starts on the free beta. A payment provider comes later (design Q8)."
      />
      <Loaded state={state} isEmpty={(d) => !d.items.length}>
        {(d) => (
          <div className="grid3">
            {d.items.map((p) => (
              <div key={p.id} className="card">
                <div className="row between">
                  <h3>{p.name}</h3>
                  {!p.active ? <span className="pill grey">Off</span> : null}
                </div>
                <div className="stat">{won(p.priceMonthly)}</div>
                <div className="muted small">code {p.code} · a month</div>
                <ul className="small">
                  {p.features.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <button
                  className="link"
                  onClick={() =>
                    setF({
                      code: p.code,
                      name: p.name,
                      price: String(p.priceMonthly),
                      features: p.features.join('\n'),
                    })
                  }
                >
                  Edit
                </button>
              </div>
            ))}
          </div>
        )}
      </Loaded>
      <form className="card form" onSubmit={save}>
        <h3>Add or change a plan</h3>
        <div className="row">
          <label>
            Code
            <input
              value={f.code}
              onChange={(e) => setF({ ...f, code: e.target.value })}
              placeholder="pro"
              required
            />
          </label>
          <label>
            Name
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </label>
          <label>
            Price a month (₩)
            <input
              value={f.price}
              onChange={(e) => setF({ ...f, price: e.target.value })}
              inputMode="numeric"
            />
          </label>
        </div>
        <label>
          What it includes (one per line)
          <textarea
            rows={3}
            value={f.features}
            onChange={(e) => setF({ ...f, features: e.target.value })}
          />
        </label>
        <ErrorNote error={act.error} />
        <div className="row">
          <button disabled={act.busy}>Save plan</button>
        </div>
      </form>
    </div>
  );
}
