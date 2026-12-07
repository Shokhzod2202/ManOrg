'use client';
import { type FormEvent, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { del, get, post } from '../../../lib/api';
import { shortDate } from '../../../lib/format';
import { useAction, useLoad } from '../../../lib/use-load';

interface Key {
  id: string;
  name: string;
  access: 'read' | 'write';
  hint: string;
  scopes: string[];
  expiresAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

const SCOPES: [string, string][] = [
  ['catalog', 'Products and prices'],
  ['inventory', 'Stock'],
  ['orders', 'Orders and deliveries'],
  ['finance', 'Payments'],
  ['staff', 'Staff and shifts'],
  ['tasks', 'Tasks'],
  ['manuals', 'Operation manuals'],
  ['expenses', 'Expenses'],
];

/**
 * Keys for the owner's own AI assistant (ChatGPT, Claude, Grok…). A key works through the same API
 * and permission checks as a person, can never delete, and can be limited to areas (M5).
 */
export default function AiKeys() {
  const state = useLoad(() => get<{ items: Key[] }>('/agent-keys'));
  const [name, setName] = useState('');
  const [access, setAccess] = useState<'read' | 'write'>('read');
  const [scopes, setScopes] = useState<string[]>([]);
  const [days, setDays] = useState('90');
  const [shown, setShown] = useState<string | null>(null);
  const act = useAction();

  async function create(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      post<Key & { key: string }>('/agent-keys', {
        name,
        access,
        scopes,
        // Never: send no end date at all (the API takes a number of days, or nothing).
        ...(days ? { expiresInDays: Number(days) } : {}),
      }),
    );
    if (r) {
      setShown(r.key);
      setName('');
      void state.reload();
    }
  }

  return (
    <div className="stack">
      <PageHead
        title="AI assistant keys"
        sub="Connect your own AI assistant. It works only through the app's API, with the access you give it, and cannot delete anything."
      />
      {shown ? (
        <div className="notice">
          <strong>Copy this key now; it is shown once.</strong>
          <div className="row" style={{ marginTop: '0.4rem' }}>
            <input
              readOnly
              value={shown}
              onFocus={(e) => e.currentTarget.select()}
              style={{ flex: 1 }}
            />
            <button className="ghost" onClick={() => void navigator.clipboard?.writeText(shown)}>
              Copy
            </button>
            <button className="link" onClick={() => setShown(null)}>
              Done
            </button>
          </div>
        </div>
      ) : null}
      <form className="card form" onSubmit={create}>
        <div className="row">
          <label style={{ flex: 2 }}>
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My assistant"
              required
            />
          </label>
          <label>
            Access
            <select value={access} onChange={(e) => setAccess(e.target.value as 'read' | 'write')}>
              <option value="read">Read only</option>
              <option value="write">Read and change</option>
            </select>
          </label>
          <label>
            Stops working after
            <select value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="365">1 year</option>
              <option value="">Never</option>
            </select>
          </label>
        </div>
        <div>
          <div className="small" style={{ fontWeight: 600, marginBottom: '0.3rem' }}>
            Areas it may use (none ticked means every area)
          </div>
          <div className="row">
            {SCOPES.map(([s, label]) => (
              <label key={s} className="check">
                <input
                  type="checkbox"
                  checked={scopes.includes(s)}
                  onChange={(e) =>
                    setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))
                  }
                />
                {label}
              </label>
            ))}
          </div>
        </div>
        <ErrorNote error={act.error} />
        <div className="row">
          <button disabled={act.busy}>Create key</button>
          <span className="muted small">Only owners create and revoke keys.</span>
        </div>
      </form>
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty="No keys yet.">
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Access</th>
                  <th>Areas</th>
                  <th>Ends</th>
                  <th>Last used</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.items.map((k) => (
                  <tr key={k.id}>
                    <td>
                      {k.name}
                      <div className="muted small">…{k.hint}</div>
                    </td>
                    <td>{k.access === 'write' ? 'Read and change' : 'Read only'}</td>
                    <td className="small">{k.scopes.length ? k.scopes.join(', ') : 'All'}</td>
                    <td className="small">{k.expiresAt ? shortDate(k.expiresAt) : 'Never'}</td>
                    <td className="small">{k.lastUsedAt ? shortDate(k.lastUsedAt) : 'Not yet'}</td>
                    <td>
                      <button
                        className="link"
                        onClick={() =>
                          void act.run(() => del(`/agent-keys/${k.id}`)).then(() => state.reload())
                        }
                      >
                        Revoke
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
