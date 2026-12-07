'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AREAS } from '../../../components/ai-areas';
import { SiteBrand } from '../../../components/top-bar';
import { ErrorNote } from '../../../components/ui';
import { ApiError, get, post } from '../../../lib/api';
import { nextQuery } from '../../../lib/next-page';
import { TYPE_LABEL, useSession } from '../../../lib/session';
import { useAction } from '../../../lib/use-load';

interface App {
  id: string;
  name: string;
  clientUri: string | null;
  redirectUriOk: boolean;
}

/**
 * Decided 2026-12-08 (owner): the consent screen for "Sign in with HAYDAR". ChatGPT or Claude
 * sends the owner here; they pick the organization, Read or Read and write, and the areas, then
 * go back to the app. Read is the default: the app gets more only when the owner says so. Nothing
 * can ever be deleted, and the connection can be removed on AI assistant keys.
 */
function Authorize() {
  const params = useSearchParams();
  const clientId = params.get('client_id') ?? '';
  const redirectUri = params.get('redirect_uri') ?? '';
  const challenge = params.get('code_challenge') ?? '';
  const method = params.get('code_challenge_method') ?? '';
  const state = params.get('state');
  const resource = params.get('resource');
  const asksWrite = /\bwrite\b/.test(params.get('scope') ?? '');
  const { me, ready, orgs, org: current } = useSession();
  const [app, setApp] = useState<App | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const owned = orgs.filter((m) => m.owner && m.role === 'admin');
  const [orgId, setOrgId] = useState<string | null>(null);
  const [access, setAccess] = useState<'read' | 'write'>('read');
  const [areas, setAreas] = useState<string[]>(AREAS.map(([a]) => a));
  const act = useAction();
  const chosen =
    owned.find((m) => m.organization.id === orgId) ??
    owned.find((m) => m.organization.id === current?.organization.id) ??
    owned[0] ??
    null;

  // Back here after sign-in or sign-up, with the same request.
  const back = `/oauth/authorize?${params.toString()}`;

  useEffect(() => {
    if (!clientId || !redirectUri) return setBroken('This sign-in link is missing its details.');
    if (params.get('response_type') !== 'code' || method !== 'S256' || !challenge) {
      return setBroken('This app asked in a way HAYDAR does not support (it needs PKCE).');
    }
    get<App>(
      `/oauth/clients/${encodeURIComponent(clientId)}?redirect_uri=${encodeURIComponent(redirectUri)}`,
      { org: null },
    )
      .then((a) =>
        a.redirectUriOk
          ? setApp(a)
          : setBroken('This app’s return address does not match. Connect it again from the app.'),
      )
      .catch((e) =>
        setBroken(
          e instanceof ApiError && e.status === 404
            ? 'This app is not registered. Connect it again from the app.'
            : 'Something went wrong. Try again.',
        ),
      );
  }, [clientId, redirectUri]);

  const back2app = (extra: Record<string, string>) => {
    const to = new URL(redirectUri);
    for (const [k, v] of Object.entries(extra)) to.searchParams.set(k, v);
    if (state !== null) to.searchParams.set('state', state);
    window.location.assign(to.toString());
  };

  const allow = async () => {
    if (!chosen) return;
    const r = await act.run(() =>
      post<{ redirectTo: string }>(
        '/oauth/authorize',
        {
          clientId,
          redirectUri,
          codeChallenge: challenge,
          codeChallengeMethod: 'S256',
          ...(state !== null ? { state } : {}),
          ...(resource ? { resource } : {}),
          access,
          // Every area ticked means every area, including ones added later.
          scopes: areas.length === AREAS.length ? [] : areas,
        },
        { org: chosen.organization.id },
      ),
    );
    if (r) window.location.assign(r.redirectTo);
  };

  if (broken)
    return (
      <Shell>
        <h2>Cannot connect</h2>
        <p className="muted">{broken}</p>
        <Link className="btn ghost" href="/">
          Go to HAYDAR
        </Link>
      </Shell>
    );
  if (!app || !ready)
    return (
      <Shell>
        <div className="empty">Loading…</div>
      </Shell>
    );

  return (
    <Shell>
      <div className="stack" data-testid="consent">
        <span className="muted small">Sign in with HAYDAR</span>
        <h2 style={{ margin: 0 }}>Connect {app.name} to HAYDAR</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {app.name} will work in one of your businesses through HAYDAR, with the access you choose
          here. It can never delete anything, and you can remove it any time on AI assistant keys.
        </p>
      </div>

      {!me ? (
        <div className="stack">
          <Link className="btn" href={`/login${nextQuery(back)}`} data-testid="consent-login">
            Sign in to continue
          </Link>
          <Link className="btn ghost" href={`/signup${nextQuery(back)}`}>
            Create an account
          </Link>
        </div>
      ) : !chosen ? (
        <p className="notice small">
          Only a business’s owner can connect an AI app, and you own none here. Ask the owner, or
          sign in as the owner.
        </p>
      ) : (
        <div className="stack">
          <label>
            Business
            <select
              value={chosen.organization.id}
              onChange={(e) => setOrgId(e.target.value)}
              data-testid="consent-org"
            >
              {owned.map((m) => (
                <option key={m.organization.id} value={m.organization.id}>
                  {m.organization.name} · {TYPE_LABEL[m.organization.type]}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="seg-field">
            <legend>What may {app.name} do?</legend>
            <div className="stack" style={{ gap: 8 }}>
              <label className="check">
                <input
                  type="radio"
                  name="access"
                  checked={access === 'read'}
                  onChange={() => setAccess('read')}
                />
                <span>
                  <b>Read</b>
                  <span className="muted small"> · see, search and report. Changes nothing.</span>
                </span>
              </label>
              <label className="check">
                <input
                  type="radio"
                  name="access"
                  checked={access === 'write'}
                  onChange={() => setAccess('write')}
                  data-testid="consent-write"
                />
                <span>
                  <b>Read and write</b>
                  <span className="muted small">
                    {' '}
                    · also add and change, such as products, stock and orders. Never delete.
                  </span>
                </span>
              </label>
              {asksWrite && access === 'read' ? (
                <span className="muted small">
                  {app.name} asks to write too. Choose Read and write only if you want it to make
                  changes.
                </span>
              ) : null}
            </div>
          </fieldset>

          <fieldset className="seg-field">
            <legend>Areas</legend>
            <div className="row wrap">
              {AREAS.map(([a, label]) => (
                <label key={a} className="check">
                  <input
                    type="checkbox"
                    checked={areas.includes(a)}
                    onChange={(e) =>
                      setAreas(e.target.checked ? [...areas, a] : areas.filter((x) => x !== a))
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <ErrorNote error={act.error} />
          <div className="row">
            <button
              type="button"
              disabled={act.busy || !areas.length}
              onClick={() => void allow()}
              data-testid="consent-allow"
            >
              {act.busy ? 'Connecting…' : `Allow ${access === 'write' ? 'read and write' : 'read'}`}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => back2app({ error: 'access_denied' })}
            >
              Cancel
            </button>
          </div>
          {!areas.length ? <span className="muted small">Tick at least one area.</span> : null}
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <div className="card form">
        <SiteBrand />
        {children}
      </div>
    </div>
  );
}

export default function AuthorizePage() {
  return (
    <Suspense>
      <Authorize />
    </Suspense>
  );
}
