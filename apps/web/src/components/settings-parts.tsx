'use client';

import { confirmAction } from './confirm';
import { StoreAppLink } from './store-app-link';
import { MoreMenu } from './menu';
import { useRouter } from 'next/navigation';
import { type FormEvent, useRef, useState } from 'react';
import { Avatar, Empty, ErrorBox, Loading, PasswordInput } from './ui';
import {
  api,
  type ApiError,
  del,
  formatDay,
  formatTime,
  get,
  patch,
  post,
  put,
  type Schemas,
} from '../lib/api';
import { opensInStoreApp, orgTypeLabel, useSession } from '../lib/session';
import { refreshApi, useApi } from '../lib/use-api';
import { LanguagePicker, t } from '../lib/i18n';
import { Flash } from './toaster';
import { Select } from './select';
import { useTelegramConnect } from './telegram-connect';

export type Access = Schemas['EmployeeAccess'];
export type Bot = Schemas['BotAccess'];
type Org = Schemas['OrganizationSummary'];
type OrgType = Schemas['OrganizationType'];

const ROLE: Record<string, string> = { admin: 'Admin', employee: 'Employee' };

/**
 * Decided 2026-11-24: one person can belong to several organizations. Switch between them, create
 * a new one (you become its admin), or apply to join another as an employee.
 */
export function Organizations() {
  const s = useSession();
  const router = useRouter();
  const [mode, setMode] = useState<'none' | 'create' | 'join'>('none');
  const [name, setName] = useState('');
  const [type, setType] = useState<OrgType>('provider');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Org[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; name: string } | null>(null);
  const memberships = s.me?.memberships ?? [];
  const active = memberships.filter((m) => m.status === 'active');
  const pending = memberships.filter((m) => m.status === 'pending');
  const mine = new Set(
    memberships.filter((m) => m.status !== 'rejected').map((m) => m.organization.id),
  );

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await post<Schemas['CreatedOrganization']>(
        '/organizations',
        { name: name.trim(), type },
        { org: null },
      );
      await s.reload();
      // Decided 2026-12-06: a distributor works in the store app; it stays listed here.
      if (opensInStoreApp(res.organization.type, s.me?.memberships)) {
        setMode('none');
        setName('');
        setCreated({ id: res.organization.id, name: res.organization.name });
        return;
      }
      s.chooseOrg(res.organization.id);
      router.push('/app');
    } catch (e2) {
      setErr(e2 as ApiError);
    } finally {
      setBusy(false);
    }
  }
  async function search(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const res = await get<{ items: Org[] }>(`/organizations?q=${encodeURIComponent(q)}`, {
        org: null,
      });
      setFound(res.items);
    } catch (e2) {
      setErr(e2 as ApiError);
    }
  }
  async function join(o: Org) {
    setBusy(true);
    setErr(null);
    try {
      // No organization chosen: the request is to join as an employee.
      await post(`/organizations/${o.id}/applications`, undefined, { org: null });
      await s.reload();
      setMsg(
        t('Applied to {name}. You can switch to it once an admin approves.', { name: o.name }),
      );
      setFound(null);
      setMode('none');
    } catch (e2) {
      setErr(e2 as ApiError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2>{t('Your organizations')}</h2>
      <ErrorBox error={err} />
      <Flash msg={msg} />
      {created ? (
        <div className="alert stack">
          <span>
            {t(
              '{name} is ready. Distributors work in the store app: products, price tiers, stores and orders. Sign in there with this same account.',
              { name: created.name },
            )}
          </span>
          <span className="row wrap">
            <StoreAppLink className="btn" orgId={created.id}>
              {t('Open in the store app')}
            </StoreAppLink>
          </span>
        </div>
      ) : null}
      {active.map((m) => {
        const here = m.organization.id === s.orgId;
        return (
          <div key={m.organization.id} className="row between wrap">
            <span>
              <b>{m.organization.name}</b>{' '}
              <span className="muted small">
                · {t(ROLE[m.role] ?? m.role)} · {t(orgTypeLabel(m.organization.type))}
              </span>
            </span>
            {opensInStoreApp(m.organization.type, s.me?.memberships) ? (
              <StoreAppLink className="btn ghost" orgId={m.organization.id}>
                {t('Open in the store app')}
              </StoreAppLink>
            ) : here ? (
              <span className="pill ok">{t('Open now')}</span>
            ) : (
              <button
                className="btn ghost"
                onClick={() => {
                  s.chooseOrg(m.organization.id);
                  router.push('/app');
                }}
              >
                {t('Switch')}
              </button>
            )}
          </div>
        );
      })}
      {pending.map((m) => (
        <div key={m.organization.id} className="row between wrap">
          <span>
            <b>{m.organization.name}</b>
          </span>
          <span className="pill warn">{t('Waiting for approval')}</span>
        </div>
      ))}
      <div className="row wrap">
        <button
          className="btn ghost"
          onClick={() => setMode(mode === 'create' ? 'none' : 'create')}
        >
          {t('Create a new organization')}
        </button>
        <button className="btn ghost" onClick={() => setMode(mode === 'join' ? 'none' : 'join')}>
          {t('Join another organization')}
        </button>
      </div>
      {mode === 'create' ? (
        <form className="stack" onSubmit={create}>
          <label className="field">
            {t('Organization name')}
            <input
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="field">
            {t('Type')}
            <Select value={type} onChange={(e) => setType(e.target.value as OrgType)}>
              <option value="provider">{t('Organization (makes and delivers products)')}</option>
              <option value="contractor">{t('Store (orders from organizations)')}</option>
              <option value="distributor">
                {t('Wholesale distributor (sells to stores, opens in the store app)')}
              </option>
            </Select>
          </label>
          <span className="muted small">
            {t('You become its admin. Your other organizations stay as they are.')}
          </span>
          <button className="btn" disabled={busy || !name.trim()}>
            {t('Create')}
          </button>
        </form>
      ) : null}
      {mode === 'join' ? (
        <form className="stack" onSubmit={search}>
          <label className="field">
            {t('Organization name')}
            <input
              required
              value={q}
              placeholder={t('Search')}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <button className="btn">{t('Search')}</button>
          <span className="muted small">
            {t('You apply as an employee. An admin of that organization approves you.')}
          </span>
          {found?.length === 0 ? (
            <p className="muted">{t('No organization with that name.')}</p>
          ) : null}
          {found?.map((o) => (
            <div key={o.id} className="row between">
              <span>{o.name}</span>
              {mine.has(o.id) ? (
                <span className="muted small">{t('Already yours')}</span>
              ) : (
                <button type="button" className="btn" disabled={busy} onClick={() => void join(o)}>
                  {t('Apply')}
                </button>
              )}
            </div>
          ))}
        </form>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-11-26: admins do not work shifts unless switched on here. Switched on, an admin
 * shows in the shift editor and timesheets and has a punch card and hours like an employee. Any
 * admin can switch it for any admin, themselves included.
 */
export function WhoWorksShifts() {
  const s = useSession();
  const { data, error, loading, reload, setData } = useApi<{ items: Schemas['Member'][] }>(
    '/members',
  );
  const [err, setErr] = useState<ApiError | null>(null);
  const admins = (data?.items ?? []).filter((m) => m.role === 'admin');

  async function toggle(m: Schemas['Member'], on: boolean) {
    setErr(null);
    // Shown at once; put back by the reload if the server refuses.
    setData({
      ...data!,
      items: data!.items.map((x) => (x.id === m.id ? { ...x, worksShifts: on } : x)),
    });
    try {
      await patch(`/members/${m.id}`, { worksShifts: on }, { ifMatch: m.version });
      reload();
      refreshApi('/shifts', '/dashboard', '/members');
      if (m.user.id === s.me?.id) await s.reload();
    } catch (e) {
      setErr(e as ApiError);
      reload();
    }
  }

  return (
    <section className="card">
      <h2>{t('Admins who work shifts')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Employees always work shifts. Switch on an admin who also works: they appear in the shift editor and timesheets, and get a punch card and their own hours.',
        )}
      </p>
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error ?? err} />
      {admins.map((m) => (
        <label key={m.id} className="row between" style={{ minHeight: 44 }}>
          <span>
            {m.displayName || m.user.name}
            {m.user.id === s.me?.id ? <span className="muted small"> · {t('You')}</span> : null}
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={m.worksShifts}
            aria-label={t('{name} works shifts', { name: m.displayName || m.user.name })}
            onChange={(e) => void toggle(m, e.target.checked)}
            style={{ width: 22, height: 22 }}
          />
        </label>
      ))}
    </section>
  );
}

/** Phase 3: English, Korean or Uzbek, kept on the account so the phone app and web match. */
export function Language() {
  const s = useSession();
  return (
    <section className="card">
      <h2>{t('Language')}</h2>
      <span className="muted small">
        {t('Screens, dates and messages show in this language on every device you sign in on.')}
      </span>
      <LanguagePicker onChange={(l) => s.setLanguage(l)} />
    </section>
  );
}

/**
 * Decided 2026-11-25: each person manages their own account here: picture, name, email, password,
 * and signing out on every device. An account made through Telegram adds its first email and
 * password here.
 */
export function Account() {
  const s = useSession();
  const router = useRouter();
  const me = s.me;
  const [name, setName] = useState(me?.name ?? '');
  const [section, setSection] = useState<'none' | 'email' | 'password'>('none');
  const [email, setEmail] = useState('');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const picture = useRef<HTMLInputElement>(null);
  if (!me) return null;
  const hasPassword = me.hasPassword;

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      await s.reload();
      setMsg(done);
      setSection('none');
      setCurrent('');
      setPassword('');
      setConfirm('');
      setEmail('');
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function saveName(e: FormEvent) {
    e.preventDefault();
    await run(() => patch('/me', { name: name.trim() }, { org: null }), t('Saved.'));
  }
  async function saveEmail(e: FormEvent) {
    e.preventDefault();
    await run(
      () =>
        patch(
          '/me',
          { email: email.trim(), ...(hasPassword ? { currentPassword: current } : {}) },
          { org: null },
        ),
      t('Email saved. Use it to sign in from now on.'),
    );
  }
  async function savePassword(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return;
    await run(async () => {
      await patch(
        '/me',
        { password, ...(hasPassword ? { currentPassword: current } : {}) },
        { org: null },
      );
      // A changed password ends every session; this device signs in again with the new one.
      if (hasPassword && me?.email) await s.signIn(me.email, password);
    }, t('Password saved. Other devices are signed out.'));
  }
  async function upload(file: File) {
    const form = new FormData();
    form.append('file', file);
    await run(() => api('POST', '/me/avatar', { form, org: null }), t('Picture saved.'));
  }
  async function signOutEverywhere() {
    if (!(await confirmAction(t('Sign out on every device, this one too?')))) return;
    try {
      await post('/me/sign-out-everywhere', undefined, { org: null });
    } finally {
      s.signOut();
      router.replace('/');
    }
  }

  const mismatch = confirm.length > 0 && confirm !== password;
  return (
    <section className="card">
      <h2>{t('Account')}</h2>
      <ErrorBox error={err} />
      <Flash msg={msg} />
      <div className="row wrap" style={{ gap: 14 }}>
        <Avatar name={me.name} url={me.avatarUrl} size={72} />
        <div className="row wrap">
          <input
            ref={picture}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = '';
            }}
          />
          <button className="btn ghost" disabled={busy} onClick={() => picture.current?.click()}>
            {me.avatarUrl ? t('Change picture') : t('Add a picture')}
          </button>
          {me.avatarUrl ? (
            <button
              className="btn ghost"
              disabled={busy}
              onClick={() =>
                void run(() => del('/me/avatar', { org: null }), t('Picture removed.'))
              }
            >
              {t('Remove picture')}
            </button>
          ) : null}
        </div>
      </div>
      <form className="row wrap" onSubmit={saveName} style={{ alignItems: 'flex-end' }}>
        <label className="field" style={{ flex: 1, minWidth: 200 }}>
          {t('Name')}
          <input value={name} required maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="btn" disabled={busy || !name.trim() || name.trim() === me.name}>
          {t('Save')}
        </button>
      </form>

      <div className="row between wrap">
        <span>
          <b>{t('Email')}</b>
          <br />
          <span className="muted">{me.email ?? t('No email yet')}</span>
        </span>
        <button
          className="btn ghost"
          onClick={() => setSection(section === 'email' ? 'none' : 'email')}
        >
          {me.email ? t('Change email') : t('Add email')}
        </button>
      </div>
      {section === 'email' ? (
        <form className="stack" onSubmit={saveEmail}>
          <label className="field">
            {t('New email')}
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          {hasPassword ? (
            <label className="field">
              {t('Current password')}
              <PasswordInput
                autoComplete="current-password"
                required
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </label>
          ) : null}
          <button className="btn" disabled={busy}>
            {t('Save email')}
          </button>
        </form>
      ) : null}

      <div className="row between wrap">
        <span>
          <b>{t('Password')}</b>
          <br />
          <span className="muted">{hasPassword ? '••••••••••' : t('No password yet')}</span>
        </span>
        <button
          className="btn ghost"
          onClick={() => setSection(section === 'password' ? 'none' : 'password')}
        >
          {hasPassword ? t('Change password') : t('Set a password')}
        </button>
      </div>
      {section === 'password' ? (
        !me.email ? (
          <span className="muted small">
            {t('Add an email first: you sign in with it and the password.')}
          </span>
        ) : (
          <form className="stack" onSubmit={savePassword}>
            {hasPassword ? (
              <label className="field">
                {t('Current password')}
                <PasswordInput
                  autoComplete="current-password"
                  required
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                />
              </label>
            ) : null}
            <label className="field">
              {t('New password (at least 8 characters)')}
              <PasswordInput
                autoComplete="new-password"
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label className="field">
              {t('Type the password again')}
              <PasswordInput
                autoComplete="new-password"
                required
                value={confirm}
                aria-invalid={mismatch}
                onChange={(e) => setConfirm(e.target.value)}
              />
              {mismatch ? <span className="err">{t('The passwords do not match.')}</span> : null}
            </label>
            <button className="btn" disabled={busy || !password || password !== confirm}>
              {t('Save password')}
            </button>
          </form>
        )
      ) : null}

      {/* Decided 2026-12-10 (owner, SET-4): Sign out lives here, with a confirm step. */}
      <h3 className="sub-head" data-testid="security">
        {t('Sign-in and security')}
      </h3>
      <div className="row between wrap">
        <span className="muted small">{t('Sign out of this device.')}</span>
        <button
          className="btn ghost"
          data-testid="sign-out"
          onClick={async () => {
            if (!(await confirmAction(t('Sign out of this device?')))) return;
            s.signOut();
            router.replace('/');
          }}
        >
          {t('Sign out')}
        </button>
      </div>
      <div className="row between wrap">
        <span className="muted small">
          {t('Lost a phone, or signed in on a shared computer? End every session.')}
        </span>
        <button className="btn ghost" onClick={() => void signOutEverywhere()}>
          {t('Sign out on all devices')}
        </button>
      </div>
    </section>
  );
}

/** EMP access (decision 2026-11-12) and bot switches (decision 2026-11-13); If-Match guards races. */
export function Switches<T extends Access | Bot>({
  title,
  sub,
  path,
  only,
}: {
  title: string;
  sub?: string;
  path: string;
  /** Show only these switches. */
  only?: string[];
}) {
  const { data, error, loading, setData } = useApi<T>(path);
  const [err, setErr] = useState<ApiError | null>(null);
  async function toggle(key: string, enabled: boolean) {
    if (!data) return;
    setErr(null);
    try {
      setData(await put<T>(path, { [key]: enabled }, { ifMatch: data.version }));
    } catch (e) {
      setErr(e as ApiError);
      setData(await get<T>(path));
    }
  }
  return (
    <section className="card">
      <h2>{t(title)}</h2>
      {sub ? (
        <p className="muted small" style={{ margin: 0 }}>
          {t(sub)}
        </p>
      ) : null}
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error ?? err} />
      {data?.areas
        .filter((a) => !only || only.includes(a.key))
        .map((a) => (
          <label key={a.key} className="row between" style={{ minHeight: 44 }}>
            <span>{t(a.label)}</span>
            <input
              type="checkbox"
              role="switch"
              checked={a.enabled}
              onChange={(e) => toggle(a.key, e.target.checked)}
              style={{ width: 22, height: 22 }}
            />
          </label>
        ))}
    </section>
  );
}

/** ACC-6: a contractor applies to buy from a bakery; it may buy from several. */
export function ApplyToProvider() {
  const { orgId } = useSession();
  const providers = useApi<{ items: Org[] }>('/providers');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Org[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  async function search(e: FormEvent) {
    e.preventDefault();
    try {
      setFound(
        (await get<{ items: Org[] }>(`/organizations?q=${encodeURIComponent(q)}`, { org: null }))
          .items,
      );
    } catch (e2) {
      setErr(e2 as ApiError);
    }
  }
  async function apply(o: Org) {
    setErr(null);
    try {
      await post(`/organizations/${o.id}/applications`, undefined, { org: orgId });
      setMsg(t('Applied to {name}. You can order once they approve.', { name: o.name }));
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  return (
    <section className="card">
      <h2>{t('Bakeries')}</h2>
      {providers.data?.items.length ? (
        <div className="row wrap">
          {providers.data.items.map((p) => (
            <span key={p.id} className="chip">
              {p.name}
            </span>
          ))}
        </div>
      ) : (
        <Empty>{t('No bakery has approved you yet.')}</Empty>
      )}
      <ErrorBox error={err} />
      <Flash msg={msg} />
      <form className="row wrap" onSubmit={search}>
        <input
          className="input"
          required
          placeholder={t('Find a bakery')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1 }}
          aria-label={t('Bakery name')}
        />
        <button className="btn">{t('Search')}</button>
      </form>
      {found
        ?.filter((o) => o.type === 'provider')
        .map((o) => (
          <div key={o.id} className="row between">
            <span>{o.name}</span>
            <button className="btn ghost" onClick={() => apply(o)}>
              {t('Apply to order')}
            </button>
          </div>
        ))}
    </section>
  );
}

/** Telegram alongside the app (decided 2026-11-13): the same notifications, in a chat. */
export function Telegram() {
  const { data, error, loading, reload } = useApi<Schemas['TelegramStatus']>('/me/telegram');
  const { connect, error: err, setError: setErr, waiting } = useTelegramConnect(reload);

  async function disconnect() {
    setErr(null);
    try {
      await del('/me/telegram', { org: null });
      reload();
    } catch (e) {
      setErr(e as ApiError);
    }
  }

  return (
    <section className="card">
      <h2>{t('Telegram')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Get your notifications in Telegram too: new tasks, order changes, deliveries and reminders.',
        )}
      </p>
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error ?? err} />
      {data && !data.available ? (
        <Empty>{t('Telegram is not set up on this server yet.')}</Empty>
      ) : null}
      {data?.available && data.connected ? (
        <div className="row between wrap">
          <span className="pill ok">Connected{data.username ? ` as @${data.username}` : ''}</span>
          <button className="btn ghost" onClick={disconnect}>
            {t('Disconnect')}
          </button>
        </div>
      ) : null}
      {data?.available && !data.connected ? (
        <div className="stack">
          <button className="btn" onClick={connect} disabled={waiting}>
            {waiting ? t('Waiting for Telegram…') : t('Connect Telegram')}
          </button>
          <span className="muted small">
            {t('Telegram opens @{bot}. Press Start there and come back.', {
              bot: data.botUsername,
            })}
          </span>
        </div>
      ) : null}
    </section>
  );
}

/** Spec section 9: the employee turns the arrival reminder off or on. */
export function ArrivalReminder() {
  const s = useSession();
  const on = s.me?.preferences?.arrivalPrompt !== false;
  const [err, setErr] = useState<ApiError | null>(null);
  async function toggle(value: boolean) {
    setErr(null);
    try {
      await patch('/me', { preferences: { arrivalPrompt: value } }, { org: null });
      await s.reload();
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  return (
    <section className="card">
      <h2>{t('Arrival reminder')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'The Haydar phone app can remind you “You came to work. Start shift” when you arrive before a planned shift. It never starts your shift by itself, and your location is never sent or stored.',
        )}
      </p>
      <ErrorBox error={err} />
      <label className="row between" style={{ minHeight: 44 }}>
        <span>{t('Remind me when I arrive')}</span>
        <input
          type="checkbox"
          role="switch"
          checked={on}
          onChange={(e) => void toggle(e.target.checked)}
          style={{ width: 22, height: 22 }}
        />
      </label>
    </section>
  );
}

/** Spec section 9: where the bakery is, the radius, and when the arrival reminder may show. */
export function BakeryLocation() {
  const { provider } = useSession();
  const { data, error, loading, setData } =
    useApi<Schemas['OrganizationLocation']>('/organization/location');
  const [form, setForm] = useState<{
    lat: string;
    lng: string;
    radius: number;
    before: number;
    after: number;
  } | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const f =
    form ??
    (data
      ? {
          lat: data.latitude?.toString() ?? '',
          lng: data.longitude?.toString() ?? '',
          radius: data.radiusM,
          before: data.windowBeforeMin,
          after: data.windowAfterMin,
        }
      : null);

  async function save(changes: Record<string, unknown>) {
    if (!data) return;
    setErr(null);
    setMsg(null);
    try {
      setData(
        await put<Schemas['OrganizationLocation']>('/organization/location', changes, {
          ifMatch: data.version,
        }),
      );
      setForm(null);
      setMsg(t('Saved.'));
    } catch (e) {
      setErr(e as ApiError);
    }
  }

  function here() {
    if (!navigator.geolocation) return setMsg(t('This device cannot share its location.'));
    navigator.geolocation.getCurrentPosition(
      (p) =>
        f &&
        setForm({ ...f, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) }),
      () => setMsg(t('Location was not shared. Type the coordinates instead.')),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <section className="card">
      <h2>{provider ? t('Bakery location') : t('Workplace location')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'The phone app reminds employees “You came to work. Start shift” when they arrive within the radius before a planned shift. It never punches by itself, and employees’ locations are never stored.',
        )}
      </p>
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error ?? err} />
      <Flash msg={msg} />
      {data && f ? (
        <>
          <label className="row between" style={{ minHeight: 44 }}>
            <span>{t('Arrival reminder on')}</span>
            <input
              type="checkbox"
              role="switch"
              checked={data.enabled}
              onChange={(e) => void save({ enabled: e.target.checked })}
              style={{ width: 22, height: 22 }}
            />
          </label>
          {/* Decided 2026-11-29: Start shift only near the bakery. */}
          <label className="row between" style={{ minHeight: 44 }}>
            <span>
              {t('Start shift only at the bakery (within {m} m)', { m: data.radiusM })}
              <br />
              <span className="muted small">
                {t(
                  'The phone shares its position once when Start shift is pressed; it is not stored.',
                )}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={data.punchNeedsLocation}
              onChange={(e) => void save({ punchNeedsLocation: e.target.checked })}
              style={{ width: 22, height: 22 }}
            />
          </label>
          <div className="grid2">
            <label className="field">
              {t('Latitude')}
              <input
                inputMode="decimal"
                value={f.lat}
                onChange={(e) => setForm({ ...f, lat: e.target.value })}
              />
            </label>
            <label className="field">
              {t('Longitude')}
              <input
                inputMode="decimal"
                value={f.lng}
                onChange={(e) => setForm({ ...f, lng: e.target.value })}
              />
            </label>
            <label className="field">
              {t('Radius (metres)')}
              <input
                type="number"
                min={30}
                max={1000}
                value={f.radius}
                onChange={(e) => setForm({ ...f, radius: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              {t('Remind from (minutes before the shift)')}
              <input
                type="number"
                min={0}
                max={240}
                value={f.before}
                onChange={(e) => setForm({ ...f, before: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              {t('Until (minutes after the start)')}
              <input
                type="number"
                min={0}
                max={240}
                value={f.after}
                onChange={(e) => setForm({ ...f, after: Number(e.target.value) })}
              />
            </label>
          </div>
          <div className="row wrap">
            <button className="btn ghost" type="button" onClick={here}>
              {t('Use this device’s location')}
            </button>
            <button
              className="btn"
              type="button"
              disabled={!form}
              onClick={() =>
                save({
                  latitude: f.lat.trim() === '' ? null : Number(f.lat),
                  longitude: f.lng.trim() === '' ? null : Number(f.lng),
                  radiusM: f.radius,
                  windowBeforeMin: f.before,
                  windowAfterMin: f.after,
                })
              }
            >
              {t('Save location')}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-11-28: private links to the wall screen. Anyone with a link sees the orders due
 * next in a browser, no account needed, and picks how it looks. Deleting a link stops only that
 * link; the full link is shown once, when it is made.
 */
export function WallLinks() {
  const { data, error, loading, reload } = useApi<{ items: Schemas['WallLink'][] }>('/wall-links');
  const [name, setName] = useState('');
  const [made, setMade] = useState<{ name: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setErr(null);
    setBusy(true);
    try {
      const row = await post<Schemas['WallLink'] & { path: string }>('/wall-links', {
        name: name.trim(),
      });
      setMade({ name: row.name, url: `${window.location.origin}${row.path}` });
      setCopied(false);
      setName('');
      reload();
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard blocked (some in-app browsers): the link stays selectable on screen.
      setCopied(false);
    }
  }

  async function remove(l: Schemas['WallLink']) {
    const ok = await confirmAction(t('Delete the link “{name}”?', { name: l.name }), {
      detail: t('Screens using this link stop showing orders at once. Other links keep working.'),
      confirmLabel: t('Delete link'),
      danger: true,
    });
    if (!ok) return;
    setErr(null);
    try {
      await del(`/wall-links/${l.id}`);
      if (made && made.name === l.name) setMade(null);
      reload();
    } catch (x) {
      setErr(x as ApiError);
    }
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const next = editing.name.trim();
    setErr(null);
    try {
      if (next) await patch(`/wall-links/${editing.id}`, { name: next });
      setEditing(null);
      reload();
    } catch (x) {
      setErr(x as ApiError);
    }
  }

  return (
    <section className="card" data-testid="wall-links">
      <h2>{t('Wall screen links')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Share a private link to the wall screen. Anyone with the link sees the orders due next in a browser, without an account, and picks how it looks. No prices or people are shown.',
        )}
      </p>
      <form className="row wrap" onSubmit={(e) => void create(e)}>
        <input
          className="input"
          style={{ flex: 1, minWidth: 160 }}
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('Name, e.g. Kitchen TV')}
          aria-label={t('Link name')}
        />
        <button className="btn" disabled={busy || !name.trim()}>
          {t('Create link')}
        </button>
      </form>
      <ErrorBox error={error ?? err} />
      {made ? (
        <div className="stack wall-made" style={{ gap: 8 }}>
          <b>{t('Link for “{name}”', { name: made.name })}</b>
          <input
            className="input"
            readOnly
            value={made.url}
            aria-label={t('Screen link')}
            data-testid="wall-link-url"
            onFocus={(e) => e.target.select()}
          />
          <div className="row wrap">
            <button type="button" className="btn" onClick={() => void copy(made.url)}>
              {copied ? t('Copied') : t('Copy link')}
            </button>
            <a className="btn ghost" href={made.url} target="_blank" rel="noreferrer">
              {t('Open')}
            </a>
          </div>
          <span className="hint-bad">
            {t(
              'Copy it now: the full link is shown only once. Lost it? Delete it and make a new one.',
            )}
          </span>
        </div>
      ) : null}
      {loading && !data ? <Loading /> : null}
      {data && !data.items.length ? <Empty>{t('No links yet.')}</Empty> : null}
      {data?.items.length ? (
        <ul className="batch-list">
          {data.items.map((l) =>
            editing?.id === l.id ? (
              <li key={l.id}>
                <form className="row wrap" style={{ flex: 1 }} onSubmit={(e) => void rename(e)}>
                  <input
                    className="input"
                    style={{ flex: 1, minWidth: 140 }}
                    autoFocus
                    maxLength={60}
                    value={editing.name}
                    aria-label={t('Link name')}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  />
                  <button className="btn small-btn">{t('Save')}</button>
                  <button
                    type="button"
                    className="btn ghost small-btn"
                    onClick={() => setEditing(null)}
                  >
                    {t('Cancel')}
                  </button>
                </form>
              </li>
            ) : (
              <li key={l.id} data-testid="wall-link">
                <span>
                  <b>{l.name}</b>
                  <span className="muted small">
                    {' '}
                    · {t('made {date}', { date: formatDay(l.createdAt) })} ·{' '}
                    {l.lastSeenAt
                      ? t('last opened {when}', {
                          when: `${formatDay(l.lastSeenAt)} ${formatTime(l.lastSeenAt)}`,
                        })
                      : t('not opened yet')}
                  </span>
                </span>
                <MoreMenu
                  label={t('More actions for {name}', { name: l.name })}
                  items={[
                    { label: t('Rename'), onSelect: () => setEditing({ id: l.id, name: l.name }) },
                    { label: t('Delete link'), danger: true, onSelect: () => void remove(l) },
                  ]}
                />
              </li>
            ),
          )}
        </ul>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-12-03: Telegram groups and topics. A group or topic connected for one contractor
 * takes its orders (/order, confirmed by the sender) and gets its delivery posts; one connected
 * for all contractors gets every delivery post. Connected with a one-time code sent in the chat.
 */
export function TelegramGroups() {
  const { data, error, loading, reload } = useApi<Schemas['TelegramGroupList']>('/telegram-groups');
  const contractors = useApi<{
    items: { contractor: { id: string; name: string } }[];
  }>('/contractors');
  const [contractorId, setContractorId] = useState('');
  const [made, setMade] = useState<Schemas['TelegramGroupCode'] | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      setMade(
        await post<Schemas['TelegramGroupCode']>('/telegram-groups/codes', {
          contractorId: contractorId || null,
        }),
      );
      setCopied(false);
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function remove(g: Schemas['TelegramGroup']) {
    const name = g.title ?? t('Telegram group');
    const ok = await confirmAction(t('Disconnect “{name}”?', { name }), {
      detail: t('The bot stops taking orders and posting deliveries there at once.'),
      confirmLabel: t('Disconnect'),
      danger: true,
    });
    if (!ok) return;
    setErr(null);
    try {
      await del(`/telegram-groups/${g.id}`);
      reload();
    } catch (x) {
      setErr(x as ApiError);
    }
  }

  const unavailable = data && !data.available;
  return (
    <section className="card" data-testid="telegram-groups">
      <h2>{t('Telegram groups')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Connect a Telegram group, or one topic of a group, to @{bot}. Connected for one store, its admins write their orders there as usual and confirm them with one tap, and its deliveries are posted there. Connected for all stores, every delivery is posted (no orders).',
          { bot: data?.botUsername ?? 'bot' },
        )}
      </p>
      {unavailable ? (
        <p className="hint-bad">{t('Telegram is not set up on this server yet.')}</p>
      ) : (
        <form className="row wrap" onSubmit={(e) => void create(e)}>
          <Select
            className="input"
            style={{ flex: 1, minWidth: 160 }}
            value={contractorId}
            onChange={(e) => setContractorId(e.target.value)}
            aria-label={t('For which store')}
            data-testid="telegram-group-contractor"
          >
            <option value="">{t('All stores (delivery posts only)')}</option>
            {contractors.data?.items.map((c) => (
              <option key={c.contractor.id} value={c.contractor.id}>
                {c.contractor.name}
              </option>
            ))}
          </Select>
          <button className="btn" disabled={busy}>
            {t('Make a connect code')}
          </button>
        </form>
      )}
      <ErrorBox error={error ?? err} />
      {made ? (
        <div className="stack wall-made" style={{ gap: 8 }} data-testid="telegram-group-code">
          <b>{t('How to connect')}</b>
          <ol className="small" style={{ margin: 0, paddingLeft: 20 }}>
            <li>
              {t('Add @{bot} to the group (for topics, the group must have topics on).', {
                bot: data?.botUsername ?? '',
              })}
            </li>
            <li>{t('Open the group, or the topic, and send this message:')}</li>
          </ol>
          <input
            className="input"
            readOnly
            value={made.command}
            aria-label={t('Connect command')}
            data-testid="telegram-group-command"
            onFocus={(e) => e.target.select()}
          />
          <div className="row wrap">
            <button type="button" className="btn" onClick={() => void copy(made.command)}>
              {copied ? t('Copied') : t('Copy')}
            </button>
            <a className="btn ghost" href={made.addToGroupUrl} target="_blank" rel="noreferrer">
              {t('Add the bot to a group')}
            </a>
          </div>
          <span className="muted small">
            {t(
              'The code works once, for one hour. Store admins connect their own Telegram in Settings before ordering.',
            )}
          </span>
        </div>
      ) : null}
      {loading && !data ? <Loading /> : null}
      {data && !data.items.length ? <Empty>{t('No groups connected yet.')}</Empty> : null}
      {data?.items.length ? (
        <ul className="batch-list">
          {data.items.map((g) => (
            <li key={g.id} data-testid="telegram-group">
              <span>
                <b>{g.title ?? t('Telegram group')}</b>
                {g.topic ? <span className="muted small"> · {t('one topic')}</span> : null}
                <span className="muted small">
                  {' '}
                  · {g.contractor ? g.contractor.name : t('All stores')} ·{' '}
                  {t('connected {date}', { date: formatDay(g.linkedAt) })}
                </span>
              </span>
              <MoreMenu
                label={t('More actions for {name}', { name: g.title ?? t('Telegram group') })}
                items={[{ label: t('Disconnect'), danger: true, onSelect: () => void remove(g) }]}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-12-25 (owner): the Bakery app offers the MCP connector too, as the store and
 * distributor apps do. ChatGPT, Claude or another assistant adds one URL, and the owner signs in
 * with HAYDAR, choosing the business (a bakery is listed there), Read or Read and write, and the
 * areas. The connector lives at https://haydar.store/mcp, with its sign-in page and the guide
 * (checked live 2026-12-25: /mcp asks for sign-in, /.well-known and /connect-ai answer). Connected
 * apps show under API keys for bots with a Revoke.
 */
const MCP_SITE = 'https://haydar.store';

export function ConnectAi() {
  const url = `${MCP_SITE}/mcp`;
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard blocked (some in-app browsers): the URL stays selectable on screen.
      setCopied(false);
    }
  }
  return (
    <section className="card stack" data-testid="connect-ai">
      <h2 style={{ margin: 0 }}>{t('Connect ChatGPT or Claude')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'In the app’s settings, add a custom connector with this URL, then sign in with HAYDAR. You choose the business, Read or Read and write, and the areas there.',
        )}
      </p>
      <div className="row" style={{ gap: 8 }}>
        <input
          className="input"
          readOnly
          value={url}
          aria-label={t('Connector URL')}
          data-testid="connector-url"
          onFocus={(e) => e.currentTarget.select()}
          style={{ flex: 1, minWidth: 0 }}
        />
        <button type="button" className="btn ghost" onClick={() => void copy()}>
          {copied ? t('Copied') : t('Copy')}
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
      <span className="muted small">
        {t(
          'It works like the in-app bot: it can never delete, owner-only data stays hidden, and every change it makes is in the history.',
        )}
      </span>
      <a className="small" href={`${MCP_SITE}/connect-ai`} target="_blank" rel="noreferrer">
        {t('Step-by-step guide')}
      </a>
    </section>
  );
}

/**
 * Decided 2026-11-29: API keys the owner gives outside bots (Grok or any agent) to use the app's
 * API. Read keys only read; read-and-write keys also add and change; no key deletes. The key is
 * shown once, with everything a bot needs to connect.
 */
export function AgentKeys({ contractor = false }: { contractor?: boolean }) {
  const { data, error, loading, reload } = useApi<{ items: Schemas['AgentKey'][] }>('/agent-keys');
  const [name, setName] = useState('');
  const [access, setAccess] = useState<'read' | 'write'>('read');
  const [made, setMade] = useState<{ name: string; access: string; key: string } | null>(null);
  const [copied, setCopied] = useState<'key' | 'setup' | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const base = typeof window === 'undefined' ? '' : `${window.location.origin}/api/v1`;

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setErr(null);
    setBusy(true);
    try {
      const row = await post<Schemas['AgentKey'] & { key: string }>('/agent-keys', {
        name: name.trim(),
        access,
      });
      setMade({ name: row.name, access: row.access, key: row.key });
      setCopied(null);
      setName('');
      reload();
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }

  // Written in English on purpose: it is read by the bot, not shown to people.
  const setup = (key: string, keyAccess: string) =>
    [
      'You can use the API of my bakery management app.',
      `Base URL: ${base}`,
      `Send this header on every request: Authorization: Bearer ${key}`,
      `API description (OpenAPI): ${base}/openapi.yaml`,
      'Start with GET /agent/whoami to see the organization and the rules.',
      ...(contractor
        ? [
            'This is a store (a buyer of the bakery): you can place and change orders, confirm deliveries, and run its own staff, products and ingredients.',
          ]
        : []),
      keyAccess === 'write'
        ? 'This key may read (GET) and add or change (POST, PUT, PATCH). It cannot delete.'
        : 'This key may only read (GET).',
      'When you edit an existing record, send If-Match with the version you read.',
      'Keep the key secret.',
    ].join('\n');

  async function copy(text: string, what: 'key' | 'setup') {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      // Clipboard blocked (some in-app browsers): the key stays selectable on screen.
      setCopied(null);
    }
  }

  async function remove(k: Schemas['AgentKey']) {
    const app = k.kind === 'oauth';
    const ok = await confirmAction(
      app
        ? t('Revoke the {app} connection?', { app: k.app ?? k.name })
        : t('Delete the key “{name}”?', { name: k.name }),
      {
        detail: app
          ? t('It stops working at once. Connect it again any time.')
          : t('A bot using this key stops at once. Other keys keep working.'),
        confirmLabel: app ? t('Revoke') : t('Delete key'),
        danger: true,
      },
    );
    if (!ok) return;
    setErr(null);
    try {
      await del(`/agent-keys/${k.id}`);
      if (made?.name === k.name) setMade(null);
      reload();
    } catch (x) {
      setErr(x as ApiError);
    }
  }

  return (
    <section className="card" data-testid="agent-keys">
      <h2>{t('API keys for bots')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {contractor
          ? t(
              'Connect an outside bot, such as Grok, to the app. It works in this organization with an admin’s permissions: it can place and change orders and run your staff, owner-only data stays hidden, it can never delete, and every change it makes is in the history.',
            )
          : t(
              'Connect an outside bot, such as Grok, to the app. It works in this organization like the in-app bot: your Bot permissions apply, owner-only data stays hidden, it can never delete, and every change it makes is in the history.',
            )}
      </p>
      <form className="stack" style={{ gap: 8 }} onSubmit={(e) => void create(e)}>
        <input
          className="input"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('Name, e.g. Grok')}
          aria-label={t('Key name')}
        />
        <div className="tabs" role="radiogroup" aria-label={t('What the bot may do')}>
          {(['read', 'write'] as const).map((a) => (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={access === a}
              className={access === a ? 'on' : ''}
              onClick={() => setAccess(a)}
            >
              {a === 'read' ? t('Read only') : t('Read and change')}
            </button>
          ))}
        </div>
        <button className="btn" disabled={busy || !name.trim()}>
          {t('Create key')}
        </button>
      </form>
      <ErrorBox error={error ?? err} />
      {made ? (
        <div className="stack wall-made" style={{ gap: 8 }}>
          <b>{t('Key for “{name}”', { name: made.name })}</b>
          <input
            className="input"
            readOnly
            value={made.key}
            aria-label={t('API key')}
            data-testid="agent-key-value"
            onFocus={(e) => e.target.select()}
          />
          <div className="row wrap">
            <button
              type="button"
              className="btn"
              onClick={() => void copy(setup(made.key, made.access), 'setup')}
            >
              {copied === 'setup' ? t('Copied') : t('Copy setup for your bot')}
            </button>
            <button type="button" className="btn ghost" onClick={() => void copy(made.key, 'key')}>
              {copied === 'key' ? t('Copied') : t('Copy key only')}
            </button>
          </div>
          <span className="muted small">
            {t('Paste the setup into your bot. It holds the key, the address and the rules.')}
          </span>
          <span className="hint-bad">
            {t(
              'Copy it now: the key is shown only once. Anyone with it can act as your bot, so keep it secret. Lost it? Delete it and make a new one.',
            )}
          </span>
        </div>
      ) : null}
      {loading && !data ? <Loading /> : null}
      {data && !data.items.length ? <Empty>{t('No keys yet.')}</Empty> : null}
      {data?.items.length ? (
        <ul className="batch-list">
          {data.items.map((k) => (
            <li key={k.id} data-testid={k.kind === 'oauth' ? 'connected-app' : 'agent-key'}>
              <span>
                <b>{k.kind === 'oauth' ? (k.app ?? k.name) : k.name}</b>{' '}
                <span className={k.access === 'write' ? 'pill warn' : 'pill'}>
                  {k.access === 'write' ? t('Read and change') : t('Read only')}
                </span>
                {k.kind === 'oauth' ? <span className="pill ok"> {t('Connected app')}</span> : null}
                <span className="muted small">
                  {' '}
                  {k.kind === 'oauth' ? '' : `· …${k.hint} · `}
                  {k.lastUsedAt
                    ? t('last used {when}', {
                        when: `${formatDay(k.lastUsedAt)} ${formatTime(k.lastUsedAt)}`,
                      })
                    : t('not used yet')}
                </span>
              </span>
              <MoreMenu
                label={t('More actions for {name}', { name: k.name })}
                items={[
                  {
                    label: k.kind === 'oauth' ? t('Revoke') : t('Delete key'),
                    danger: true,
                    onSelect: () => void remove(k),
                  },
                ]}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-11-29: contractors' order changes can be accepted automatically, so a change is
 * never lost waiting for, or by, a decision. Every change stays in the change history on Orders.
 */
export function OrderChangeSettings() {
  const { data, error, setData } = useApi<{ autoAccept: boolean; version: number }>(
    '/organization/order-changes',
  );
  const [err, setErr] = useState<ApiError | null>(null);
  async function toggle(on: boolean) {
    if (!data) return;
    setErr(null);
    try {
      setData(
        await put<{ autoAccept: boolean; version: number }>(
          '/organization/order-changes',
          { autoAccept: on },
          { ifMatch: data.version },
        ),
      );
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  return (
    <section className="card" data-testid="order-change-settings">
      <h2>{t('Order changes')}</h2>
      <ErrorBox error={error ?? err} />
      {data ? (
        <label className="row between" style={{ minHeight: 44 }}>
          <span>
            {t("Accept stores' order changes automatically")}
            <br />
            <span className="muted small">
              {t(
                'On: a change a store saves is applied to the order at once, without anyone accepting it. Every change stays in the order change history.',
              )}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={data.autoAccept}
            aria-label={t("Accept stores' order changes automatically")}
            onChange={(e) => void toggle(e.target.checked)}
            style={{ width: 22, height: 22 }}
          />
        </label>
      ) : null}
    </section>
  );
}
