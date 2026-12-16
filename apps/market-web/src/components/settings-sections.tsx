'use client';
/**
 * Decided 2026-12-07 (owner): the store app's settings take the Bakery app's account and
 * organization sections, in the same card layout: account, Telegram, workplace location, what
 * employees may read, and admins who work shifts. Same API, so the server checks everything.
 */
import { type FormEvent, useRef, useState } from 'react';
import { Qr } from './qr';
import { telegramStatus, useTelegramConnect } from './telegram-connect';
import { ErrorNote, Loaded } from './ui';
import { ApiError, del, get, patch, post, put, sessionCall } from '../lib/api';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

function message(e: unknown): string {
  return e instanceof ApiError ? e.message : t('Something went wrong. Try again.');
}

export function Avatar({
  name,
  url,
  size = 40,
}: {
  name: string;
  url?: string | null;
  size?: number;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return url ? (
    <img src={url} alt="" width={size} height={size} className="avatar" />
  ) : (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials || '?'}
    </span>
  );
}

export function Switch({
  label,
  sub,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  sub?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="switch-row">
      <span>
        {label}
        {sub ? <span className="muted small"> {sub}</span> : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

/** Picture, name, email, password and signing out everywhere (Bakery app: Account). */
export function AccountSection() {
  const s = useSession();
  const me = s.me;
  const [section, setSection] = useState<'none' | 'email' | 'password'>('none');
  const [name, setName] = useState(me?.name ?? '');
  const [email, setEmail] = useState('');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picture = useRef<HTMLInputElement>(null);
  if (!me) return null;
  const hasPassword = me.hasPassword !== false;

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await fn();
      await s.reloadMe();
      setMsg(done);
      setSection('none');
      setCurrent('');
      setPassword('');
      setConfirm('');
      setEmail('');
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  }
  const mismatch = confirm.length > 0 && confirm !== password;

  return (
    <section className="card stack" data-testid="account">
      <h2>{t('Account')}</h2>
      <ErrorNote error={err} />
      {msg ? <div className="notice ok">{msg}</div> : null}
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
              e.target.value = '';
              if (!f) return;
              const form = new FormData();
              form.append('file', f);
              void run(() => post('/me/avatar', form, { org: null }), t('Picture saved.'));
            }}
          />
          <button className="ghost" disabled={busy} onClick={() => picture.current?.click()}>
            {me.avatarUrl ? t('Change picture') : t('Add a picture')}
          </button>
          {me.avatarUrl ? (
            <button
              className="ghost"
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
      <form
        className="row wrap"
        style={{ alignItems: 'flex-end' }}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void run(() => patch('/me', { name: name.trim() }, { org: null }), 'Saved.');
        }}
      >
        <label style={{ flex: 1, minWidth: 200 }}>
          {t('Name')}
          <input value={name} required maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        <button disabled={busy || !name.trim() || name.trim() === me.name}>{t('Save')}</button>
      </form>

      <div className="row between wrap">
        <span>
          <b>{t('Email')}</b>
          <br />
          <span className="muted">{me.email ?? t('No email yet')}</span>
        </span>
        <button
          className="ghost"
          onClick={() => setSection(section === 'email' ? 'none' : 'email')}
        >
          {me.email ? t('Change email') : t('Add email')}
        </button>
      </div>
      {section === 'email' ? (
        <form
          className="stack"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void run(
              () =>
                patch(
                  '/me',
                  { email: email.trim(), ...(hasPassword ? { currentPassword: current } : {}) },
                  { org: null },
                ),
              t('Email saved. Use it to sign in from now on.'),
            );
          }}
        >
          <label>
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
            <label>
              {t('Current password')}
              <input
                type="password"
                autoComplete="current-password"
                required
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </label>
          ) : null}
          <button disabled={busy}>{t('Save email')}</button>
        </form>
      ) : null}

      <div className="row between wrap">
        <span>
          <b>{t('Password')}</b>
          <br />
          <span className="muted">{hasPassword ? '••••••••••' : t('No password yet')}</span>
        </span>
        <button
          className="ghost"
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
          <form
            className="stack"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (password !== confirm) return;
              void run(async () => {
                await patch(
                  '/me',
                  { password, ...(hasPassword ? { currentPassword: current } : {}) },
                  { org: null },
                );
                // A new password ends every session; this device signs in again with it.
                if (hasPassword && me.email)
                  await sessionCall('login', { email: me.email, password });
              }, t('Password saved. Other devices are signed out.'));
            }}
          >
            {hasPassword ? (
              <label>
                {t('Current password')}
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                />
              </label>
            ) : null}
            <label>
              {t('New password (at least 10 characters)')}
              <input
                type="password"
                autoComplete="new-password"
                minLength={10}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label>
              {t('Type the password again')}
              <input
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                aria-invalid={mismatch}
                onChange={(e) => setConfirm(e.target.value)}
              />
              {mismatch ? (
                <span className="field-error">{t('The passwords do not match.')}</span>
              ) : null}
            </label>
            <button disabled={busy || !password || password !== confirm}>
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
          className="ghost"
          data-testid="sign-out"
          onClick={async () => {
            if (!window.confirm(t('Sign out of this device?'))) return;
            await s.signOut();
          }}
        >
          {t('Sign out')}
        </button>
      </div>
      <div className="row between wrap">
        <span className="muted small">
          {t('Lost a phone, or signed in on a shared computer? End every session.')}
        </span>
        <button
          className="ghost"
          onClick={async () => {
            if (!window.confirm(t('Sign out on every device, this one too?'))) return;
            try {
              await post('/me/sign-out-everywhere', undefined, { org: null });
            } finally {
              await s.signOut();
            }
          }}
        >
          {t('Sign out on all devices')}
        </button>
      </div>
    </section>
  );
}

/**
 * The store's notifications in a Telegram chat. Decided 2026-12-10 (Shokhzod): stores and
 * distributors use the store bot (@Haydar_store_bot), so this connects to /me/telegram/store;
 * the bakery bot stays in the bakery app. A computer shows the one-time link as a QR code, and
 * the page checks every few seconds until the chat is connected (for five minutes).
 */
export function TelegramSection() {
  const st = useLoad(telegramStatus);
  const {
    connect,
    error: err,
    setError: setErr,
    waiting,
    qr,
  } = useTelegramConnect(() => void st.reload());

  return (
    <section className="card stack" data-testid="telegram">
      <h2>{t('Telegram')}</h2>
      <ErrorNote error={err} />
      <Loaded state={st}>
        {(d) =>
          !d.available ? (
            <div className="empty">{t('Telegram is not set up on this server yet.')}</div>
          ) : d.connected ? (
            <div className="row between wrap">
              <span className="pill ok">
                {t('Connected')}
                {d.username ? ` as @${d.username}` : ''}
              </span>
              <button
                className="ghost"
                onClick={async () => {
                  setErr(null);
                  try {
                    await del('/me/telegram/store', { org: null });
                  } catch (e) {
                    setErr(message(e));
                  }
                  void st.reload();
                }}
              >
                {t('Disconnect')}
              </button>
            </div>
          ) : (
            <div className="stack">
              {qr ? (
                <div className="stack tg-qr">
                  <Qr text={qr} size={200} label={t('QR code to connect Telegram')} />
                  <span className="muted small">
                    {t('Scan this with your phone camera. Telegram opens @{bot}; press Start.', {
                      bot: d.botUsername ?? '',
                    })}
                  </span>
                </div>
              ) : null}
              <button onClick={() => void connect()} disabled={waiting}>
                {waiting ? t('Waiting for Telegram…') : t('Connect Telegram')}
              </button>
              {!qr ? (
                <span className="muted small">
                  {t('Telegram opens @{botUsername}. Press Start there and come back.', {
                    botUsername: d.botUsername,
                  })}
                </span>
              ) : null}
            </div>
          )
        }
      </Loaded>
    </section>
  );
}

interface Location {
  enabled: boolean;
  punchNeedsLocation: boolean;
  /** The business address (Business details) the place comes from. */
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  radiusM: number;
  windowBeforeMin: number;
  windowAfterMin: number;
  version: number;
}

/**
 * Arrival reminder and Start shift near the workplace (Bakery app: Workplace location).
 * Decided 2026-12-16 (owner): the place comes from the business address, not typed coordinates.
 * The address is the same field as Business details; the device-location button stays as a backup
 * for an address the map cannot find.
 */
export function LocationSection() {
  const loc = useLoad(() => get<Location>('/organization/location'));
  const [form, setForm] = useState<{
    address: string;
    /** Set by "Use this device’s location"; sent instead of looking the address up. */
    device: { latitude: number; longitude: number } | null;
    radius: number;
    before: number;
    after: number;
  } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const data = loc.data;
  const f =
    form ??
    (data
      ? {
          address: data.address ?? '',
          device: null,
          radius: data.radiusM,
          before: data.windowBeforeMin,
          after: data.windowAfterMin,
        }
      : null);

  async function save(changes: Record<string, unknown>) {
    if (!data) return;
    setErr(null);
    setMsg(null);
    setSaving(true);
    try {
      loc.setData(
        await put<Location>('/organization/location', changes, { ifMatch: data.version }),
      );
      setForm(null);
      setMsg('Saved.');
    } catch (e) {
      setErr(
        e instanceof ApiError && e.fields.address
          ? t(
              'This address was not found on the map. Check it, or use this device’s location at the store.',
            )
          : e instanceof ApiError && e.code === 'ADDRESS_LOOKUP_UNAVAILABLE'
            ? t(
                'Finding addresses on the map is not available right now. Use this device’s location at the store instead.',
              )
            : message(e),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card stack" data-testid="location">
      <h2>{t('Workplace location')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'The phone app reminds employees “You came to work. Start shift” when they arrive within the radius before a planned shift. It never punches by itself, and employees’ locations are never stored.',
        )}
      </p>
      <Loaded state={loc}>
        {(d) =>
          f ? (
            <>
              <Switch
                label={t('Arrival reminder on')}
                checked={d.enabled}
                onChange={(on) => void save({ enabled: on })}
              />
              <Switch
                label={t('Start shift only at the store (within {radiusM} m)', {
                  radiusM: d.radiusM,
                })}
                sub={t(
                  'The phone shares its position once when Start shift is pressed; it is not stored.',
                )}
                checked={d.punchNeedsLocation}
                onChange={(on) => void save({ punchNeedsLocation: on })}
              />
              <label>
                {t('Address')}
                <input
                  data-testid="location-address"
                  autoComplete="street-address"
                  maxLength={300}
                  value={f.address}
                  placeholder={t('Road address, e.g. 인천광역시 미추홀구 인하로 99')}
                  onChange={(e) => setForm({ ...f, address: e.target.value })}
                />
              </label>
              <p className="muted small" style={{ margin: 0 }} data-testid="location-place">
                {f.device
                  ? t('Place taken from this device. Save to keep it.')
                  : d.latitude !== null && d.longitude !== null
                    ? t(
                        '✓ On the map. The same address as Business details; a change here changes it there too.',
                      )
                    : t('Not on the map yet. Type the store’s address and save.')}
              </p>
              <div className="grid2">
                <label>
                  {t('Radius (metres)')}
                  <input
                    type="number"
                    min={30}
                    max={1000}
                    value={f.radius}
                    onChange={(e) => setForm({ ...f, radius: Number(e.target.value) })}
                  />
                </label>
                <label>
                  {t('Remind from (minutes before the shift)')}
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={f.before}
                    onChange={(e) => setForm({ ...f, before: Number(e.target.value) })}
                  />
                </label>
                <label>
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
              {/* Next to Save, where the person is looking when an address is not found. */}
              <ErrorNote error={err} />
              {msg ? <div className="notice ok">{msg}</div> : null}
              <div className="row wrap">
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    if (!navigator.geolocation)
                      return setMsg(t('This device cannot share its location.'));
                    navigator.geolocation.getCurrentPosition(
                      (p) =>
                        setForm({
                          ...f,
                          device: {
                            latitude: Number(p.coords.latitude.toFixed(6)),
                            longitude: Number(p.coords.longitude.toFixed(6)),
                          },
                        }),
                      () => setMsg(t('Location was not shared. Type the address instead.')),
                      { enableHighAccuracy: true, timeout: 10_000 },
                    );
                  }}
                >
                  {t('Use this device’s location')}
                </button>
                <button
                  type="button"
                  data-testid="location-save"
                  disabled={!form || saving}
                  onClick={() => {
                    const address = f.address.trim();
                    // Look the address up only when it changed or the store is not placed yet.
                    const lookUp =
                      address !== '' &&
                      (address !== (d.address ?? '') ||
                        d.latitude === null ||
                        d.longitude === null);
                    void save({
                      ...(f.device
                        ? { ...f.device, ...(address !== '' ? { address } : {}) }
                        : lookUp
                          ? { address }
                          : {}),
                      radiusM: f.radius,
                      windowBeforeMin: f.before,
                      windowAfterMin: f.after,
                    });
                  }}
                >
                  {saving ? t('Saving…') : t('Save location')}
                </button>
              </div>
            </>
          ) : null
        }
      </Loaded>
    </section>
  );
}

interface Access {
  areas: { key: string; label: string; enabled: boolean }[];
  version: number;
}

/**
 * What employees may read (Bakery app: Employee access). A store's employees never see its
 * orders, deliveries or money, so only these switches show.
 */
export function EmployeeAccessSection() {
  const acc = useLoad(() => get<Access>('/organization/employee-access'));
  const [err, setErr] = useState<string | null>(null);
  const shown = new Set(['allShifts', 'outputAll', 'ingredientPrices']);
  return (
    <section className="card stack" data-testid="employee-access">
      <h2>{t('Employee access')}</h2>
      <ErrorNote error={err} />
      <Loaded state={acc}>
        {(d) => (
          <div>
            {d.areas
              .filter((a) => shown.has(a.key))
              .map((a) => (
                <Switch
                  key={a.key}
                  label={a.label}
                  checked={a.enabled}
                  onChange={async (on) => {
                    setErr(null);
                    try {
                      acc.setData(
                        await put<Access>(
                          '/organization/employee-access',
                          { [a.key]: on },
                          { ifMatch: d.version },
                        ),
                      );
                    } catch (e) {
                      setErr(message(e));
                      void acc.reload();
                    }
                  }}
                />
              ))}
          </div>
        )}
      </Loaded>
    </section>
  );
}

interface Member {
  id: string;
  role: 'admin' | 'employee';
  worksShifts: boolean;
  displayName?: string | null;
  user: { id: string; name: string };
  version: number;
}

/** Admins who also work shifts (Bakery app: Admins who work shifts). */
export function WhoWorksShiftsSection() {
  const { me, reloadMe } = useSession();
  const members = useLoad(() => get<{ items: Member[] }>('/members'));
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="card stack" data-testid="who-works-shifts">
      <h2>{t('Admins who work shifts')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Employees always work shifts. Switch on an admin who also works: they appear in the shift editor and timesheets, and get a punch card and their own hours.',
        )}
      </p>
      <ErrorNote error={err} />
      <Loaded state={members}>
        {(d) => (
          <div>
            {d.items
              .filter((m) => m.role === 'admin')
              .map((m) => (
                <Switch
                  key={m.id}
                  label={m.displayName || m.user.name}
                  sub={m.user.id === me?.id ? t('· You') : undefined}
                  checked={m.worksShifts}
                  onChange={async (on) => {
                    setErr(null);
                    try {
                      await patch(`/members/${m.id}`, { worksShifts: on }, { ifMatch: m.version });
                      if (m.user.id === me?.id) await reloadMe();
                    } catch (e) {
                      setErr(message(e));
                    }
                    void members.reload();
                  }}
                />
              ))}
          </div>
        )}
      </Loaded>
    </section>
  );
}
