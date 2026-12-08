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
import { t } from '../../../lib/i18n';

interface App {
  id: string;
  name: string;
  clientUri: string | null;
  redirectUriOk: boolean;
}

/**
 * Decided 2026-12-08 (owner): the consent screen for "Sign in with HAYDAR". ChatGPT or Claude
 * sends the owner here; they tick the businesses (one or several: one sign-in may cover them all,
 * decided 2026-12-08), Read or Read and write, and the areas, then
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
  /** Ticked businesses; until the owner changes them, the one they are in. */
  const [picked, setPicked] = useState<string[] | null>(null);
  const [access, setAccess] = useState<'read' | 'write'>('read');
  const [areas, setAreas] = useState<string[]>(AREAS.map(([a]) => a));
  const act = useAction();
  const start =
    owned.find((m) => m.organization.id === current?.organization.id) ?? owned[0] ?? null;
  const ticked = picked ?? (start ? [start.organization.id] : []);
  // In the order they are listed; the first is the request's business.
  const chosenIds = owned.map((m) => m.organization.id).filter((id) => ticked.includes(id));
  const chosen = owned.find((m) => m.organization.id === chosenIds[0]) ?? null;
  const allTicked = owned.length > 0 && chosenIds.length === owned.length;
  const tick = (id: string, on: boolean) =>
    setPicked(on ? [...ticked, id] : ticked.filter((x) => x !== id));

  // Back here after sign-in or sign-up, with the same request.
  const back = `/oauth/authorize?${params.toString()}`;

  useEffect(() => {
    if (!clientId || !redirectUri) return setBroken(t('This sign-in link is missing its details.'));
    if (params.get('response_type') !== 'code' || method !== 'S256' || !challenge) {
      return setBroken(t('This app asked in a way HAYDAR does not support (it needs PKCE).'));
    }
    get<App>(
      `/oauth/clients/${encodeURIComponent(clientId)}?redirect_uri=${encodeURIComponent(redirectUri)}`,
      { org: null },
    )
      .then((a) =>
        a.redirectUriOk
          ? setApp(a)
          : setBroken(
              t('This app’s return address does not match. Connect it again from the app.'),
            ),
      )
      .catch((e) =>
        setBroken(
          e instanceof ApiError && e.status === 404
            ? t('This app is not registered. Connect it again from the app.')
            : t('Something went wrong. Try again.'),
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
          ...(chosenIds.length > 1 ? { organizationIds: chosenIds } : {}),
        },
        { org: chosen.organization.id },
      ),
    );
    if (r) window.location.assign(r.redirectTo);
  };

  if (broken)
    return (
      <Shell>
        <h2>{t('Cannot connect')}</h2>
        <p className="muted">{broken}</p>
        <Link className="btn ghost" href="/">
          {t('Go to HAYDAR')}
        </Link>
      </Shell>
    );
  if (!app || !ready)
    return (
      <Shell>
        <div className="empty">{t('Loading…')}</div>
      </Shell>
    );

  return (
    <Shell>
      <div className="stack" data-testid="consent">
        <span className="muted small">{t('Sign in with HAYDAR')}</span>
        <h2 style={{ margin: 0 }}>{t('Connect {name} to HAYDAR', { name: app.name })}</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {t(
            '{name} will work in the businesses you choose through HAYDAR, with the access you choose here. It can never delete anything, and you can remove it any time on AI assistant keys.',
            { name: app.name },
          )}
        </p>
      </div>

      {!me ? (
        <div className="stack">
          <Link className="btn" href={`/login${nextQuery(back)}`} data-testid="consent-login">
            {t('Sign in to continue')}
          </Link>
          <Link className="btn ghost" href={`/signup${nextQuery(back)}`}>
            {t('Create an account')}
          </Link>
        </div>
      ) : !owned.length ? (
        <p className="notice small">
          {t(
            'Only a business’s owner can connect an AI app, and you own none here. Ask the owner, or sign in as the owner.',
          )}
        </p>
      ) : (
        <div className="stack">
          <fieldset className="seg-field" data-testid="consent-orgs">
            <legend>{owned.length > 1 ? t('Businesses') : t('Business')}</legend>
            <div className="stack" style={{ gap: 8 }}>
              {owned.length > 1 ? (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={allTicked}
                    onChange={(e) =>
                      setPicked(e.target.checked ? owned.map((m) => m.organization.id) : [])
                    }
                    data-testid="consent-all"
                  />
                  <b>{t('All my businesses ({n})', { n: owned.length })}</b>
                </label>
              ) : null}
              {owned.map((m) => (
                <label key={m.organization.id} className="check">
                  <input
                    type="checkbox"
                    checked={ticked.includes(m.organization.id)}
                    onChange={(e) => tick(m.organization.id, e.target.checked)}
                    data-testid="consent-org"
                  />
                  <span>
                    {m.organization.name}
                    <span className="muted small"> · {t(TYPE_LABEL[m.organization.type])}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="seg-field">
            <legend>{t('What may {name} do?', { name: app.name })}</legend>
            <div className="stack" style={{ gap: 8 }}>
              <label className="check">
                <input
                  type="radio"
                  name="access"
                  checked={access === 'read'}
                  onChange={() => setAccess('read')}
                />
                <span>
                  <b>{t('Read')}</b>
                  <span className="muted small">
                    {' '}
                    {t('· see, search and report. Changes nothing.')}
                  </span>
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
                  <b>{t('Read and write')}</b>
                  <span className="muted small">
                    {' '}
                    {t('· also add and change, such as products, stock and orders. Never delete.')}
                  </span>
                </span>
              </label>
              {asksWrite && access === 'read' ? (
                <span className="muted small">
                  {t(
                    '{name} asks to write too. Choose Read and write only if you want it to make changes.',
                    { name: app.name },
                  )}
                </span>
              ) : null}
            </div>
          </fieldset>

          <fieldset className="seg-field">
            <legend>{t('Areas')}</legend>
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
                  {t(label)}
                </label>
              ))}
            </div>
          </fieldset>

          <ErrorNote error={act.error} />
          <div className="row">
            <button
              type="button"
              disabled={act.busy || !areas.length || !chosen}
              onClick={() => void allow()}
              data-testid="consent-allow"
            >
              {act.busy
                ? t('Connecting…')
                : access === 'write'
                  ? t('Allow read and write')
                  : t('Allow read')}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => back2app({ error: 'access_denied' })}
            >
              {t('Cancel')}
            </button>
          </div>
          {!chosen ? <span className="muted small">{t('Tick at least one business.')}</span> : null}
          {!areas.length ? (
            <span className="muted small">{t('Tick at least one area.')}</span>
          ) : null}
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
