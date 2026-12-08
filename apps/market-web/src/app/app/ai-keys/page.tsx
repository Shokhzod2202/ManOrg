'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { AREAS, areaLabel } from '../../../components/ai-areas';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { del, get, post } from '../../../lib/api';
import { shortDate } from '../../../lib/format';
import { useAction, useLoad } from '../../../lib/use-load';
import { mark, t } from '../../../lib/i18n';

interface Key {
  id: string;
  name: string;
  /** Decided 2026-12-08: an API key, or a ChatGPT/Claude connection (Sign in with HAYDAR). */
  kind: 'key' | 'oauth';
  app: string | null;
  access: 'read' | 'write';
  hint: string;
  scopes: string[];
  expiresAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
}

const LEVEL = { read: mark('Read'), write: mark('Read and write') } as const;
const areasText = (s: string[]) => (s.length ? s.map(areaLabel).join(', ') : t('All areas'));

/**
 * Keys and connections for the owner's own AI assistant (ChatGPT, Claude, Grok…). Both work
 * through the same API and permission checks as a person, can never delete, and can be limited
 * to areas (M5). Decided 2026-12-08 (owner): ChatGPT and Claude connect with one URL (the MCP
 * connector) and show here as connected apps, each with its level and a Revoke.
 */
export default function AiKeys() {
  const state = useLoad(() => get<{ items: Key[] }>('/agent-keys'));
  const [name, setName] = useState('');
  const [access, setAccess] = useState<'read' | 'write'>('read');
  const [scopes, setScopes] = useState<string[]>([]);
  const [days, setDays] = useState('90');
  const [shown, setShown] = useState<string | null>(null);
  const [origin, setOrigin] = useState('https://haydar.store');
  const act = useAction();
  useEffect(() => setOrigin(window.location.origin), []);
  const mcpUrl = `${origin}/mcp`;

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

  async function revoke(k: Key) {
    const what =
      k.kind === 'oauth'
        ? t('the {app} connection', { app: k.app ?? k.name })
        : t('the key “{name}”', { name: k.name });
    if (!window.confirm(t('Revoke {what}? It stops working at once.', { what }))) return;
    await act.run(() => del(`/agent-keys/${k.id}`));
    void state.reload();
  }

  const apps = state.data?.items.filter((k) => k.kind === 'oauth') ?? [];

  return (
    <div className="stack">
      <PageHead
        title={t('AI assistant keys')}
        sub={t(
          "Connect your own AI assistant. It works only through the app's API, with the access you give it, and cannot delete anything.",
        )}
      />

      <section className="card stack" data-testid="connect-ai">
        <div>
          <h2 style={{ margin: 0 }}>{t('Connect ChatGPT or Claude')}</h2>
          <span className="muted small">
            {t(
              'In the app’s settings, add a custom connector with this URL, then sign in with HAYDAR. You choose the business, Read or Read and write, and the areas there.',
            )}
          </span>
        </div>
        <div className="row">
          <input
            readOnly
            value={mcpUrl}
            aria-label={t('Connector URL')}
            onFocus={(e) => e.currentTarget.select()}
            style={{ flex: 1 }}
          />
          <button
            type="button"
            className="ghost"
            onClick={() => void navigator.clipboard?.writeText(mcpUrl)}
          >
            {t('Copy')}
          </button>
        </div>
        <ol className="small muted" style={{ margin: 0, paddingLeft: '1.2rem' }}>
          <li>{t('Claude: Settings → Connectors → Add custom connector, and paste the URL.')}</li>
          <li>
            {t(
              'ChatGPT: Settings → Apps and connectors (with developer mode on) → create a connector with this URL.',
            )}
          </li>
          <li>{t('Sign in with HAYDAR when asked, and choose what it may do.')}</li>
        </ol>
        <a className="small" href="/connect-ai" target="_blank" rel="noreferrer">
          {t('Step-by-step guide')}
        </a>
      </section>

      {apps.length ? (
        <section className="card" data-testid="connected-apps">
          <h2 style={{ marginTop: 0 }}>{t('Connected apps')}</h2>
          <table>
            <thead>
              <tr>
                <th>{t('App')}</th>
                <th>{t('Access')}</th>
                <th>{t('Areas')}</th>
                <th>{t('Connected')}</th>
                <th>{t('Last used')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {apps.map((k) => (
                <tr key={k.id} data-testid="connected-app">
                  <td>
                    <b>{k.app ?? k.name}</b>
                  </td>
                  <td>
                    <span className={`pill ${k.access === 'write' ? 'warn' : ''}`}>
                      {t(LEVEL[k.access])}
                    </span>
                  </td>
                  <td className="small">{areasText(k.scopes)}</td>
                  <td className="small">{shortDate(k.createdAt)}</td>
                  <td className="small">{k.lastUsedAt ? shortDate(k.lastUsedAt) : t('Not yet')}</td>
                  <td>
                    <button className="link" onClick={() => void revoke(k)}>
                      {t('Revoke')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {shown ? (
        <div className="notice">
          <strong>{t('Copy this key now; it is shown once.')}</strong>
          <div className="row" style={{ marginTop: '0.4rem' }}>
            <input
              readOnly
              value={shown}
              onFocus={(e) => e.currentTarget.select()}
              style={{ flex: 1 }}
            />
            <button className="ghost" onClick={() => void navigator.clipboard?.writeText(shown)}>
              {t('Copy')}
            </button>
            <button className="link" onClick={() => setShown(null)}>
              {t('Done')}
            </button>
          </div>
        </div>
      ) : null}

      <h2 className="group-name">{t('API keys')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'For assistants that take a key instead of signing in. A key also works as a Bearer token on the connector URL above.',
        )}
      </p>
      <form className="card form" onSubmit={create}>
        <div className="row">
          <label style={{ flex: 2 }}>
            {t('Name')}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('My assistant')}
              required
            />
          </label>
          <label>
            {t('Access')}
            <select value={access} onChange={(e) => setAccess(e.target.value as 'read' | 'write')}>
              <option value="read">{t('Read')}</option>
              <option value="write">{t('Read and write (create and edit, never delete)')}</option>
            </select>
          </label>
          <label>
            {t('Stops working after')}
            <select value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="30">{t('30 days')}</option>
              <option value="90">{t('90 days')}</option>
              <option value="365">{t('1 year')}</option>
              <option value="">{t('Never')}</option>
            </select>
          </label>
        </div>
        <div>
          <div className="small" style={{ fontWeight: 600, marginBottom: '0.3rem' }}>
            {t('Areas it may use (none ticked means every area)')}
          </div>
          <div className="row">
            {AREAS.map(([s, label]) => (
              <label key={s} className="check">
                <input
                  type="checkbox"
                  checked={scopes.includes(s)}
                  onChange={(e) =>
                    setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))
                  }
                />
                {t(label)}
              </label>
            ))}
          </div>
        </div>
        <ErrorNote error={act.error} />
        <div className="row">
          <button disabled={act.busy}>{t('Create key')}</button>
          <span className="muted small">{t('Only owners create and revoke keys.')}</span>
        </div>
      </form>
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.some((k) => k.kind !== 'oauth')}
        empty={t('No keys yet.')}
      >
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>{t('Key')}</th>
                  <th>{t('Access')}</th>
                  <th>{t('Areas')}</th>
                  <th>{t('Ends')}</th>
                  <th>{t('Last used')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.items
                  .filter((k) => k.kind !== 'oauth')
                  .map((k) => (
                    <tr key={k.id}>
                      <td>
                        {k.name}
                        <div className="muted small">…{k.hint}</div>
                      </td>
                      <td>{t(LEVEL[k.access])}</td>
                      <td className="small">{areasText(k.scopes)}</td>
                      <td className="small">{k.expiresAt ? shortDate(k.expiresAt) : t('Never')}</td>
                      <td className="small">
                        {k.lastUsedAt ? shortDate(k.lastUsedAt) : t('Not yet')}
                      </td>
                      <td>
                        <button className="link" onClick={() => void revoke(k)}>
                          {t('Revoke')}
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
