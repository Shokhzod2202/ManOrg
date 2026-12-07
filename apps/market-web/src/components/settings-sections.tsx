'use client';
/**
 * Decided 2026-12-07 (owner): the store app's settings take the Bakery app's account and
 * organization sections, in the same card layout: account, Telegram, workplace location, what
 * employees may read, and admins who work shifts. Same API, so the server checks everything.
 */
import { type FormEvent, useRef, useState } from 'react';
import { ErrorNote, Loaded } from './ui';
import { ApiError, del, get, patch, post, put, sessionCall } from '../lib/api';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';

function message(e: unknown): string {
  return e instanceof ApiError ? e.message : 'Something went wrong. Try again.';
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
      <h2>Account</h2>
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
              void run(() => post('/me/avatar', form, { org: null }), 'Picture saved.');
            }}
          />
          <button className="ghost" disabled={busy} onClick={() => picture.current?.click()}>
            {me.avatarUrl ? 'Change picture' : 'Add a picture'}
          </button>
          {me.avatarUrl ? (
            <button
              className="ghost"
              disabled={busy}
              onClick={() => void run(() => del('/me/avatar', { org: null }), 'Picture removed.')}
            >
              Remove picture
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
          Name
          <input value={name} required maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        <button disabled={busy || !name.trim() || name.trim() === me.name}>Save</button>
      </form>

      <div className="row between wrap">
        <span>
          <b>Email</b>
          <br />
          <span className="muted">{me.email ?? 'No email yet'}</span>
        </span>
        <button
          className="ghost"
          onClick={() => setSection(section === 'email' ? 'none' : 'email')}
        >
          {me.email ? 'Change email' : 'Add email'}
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
              'Email saved. Use it to sign in from now on.',
            );
          }}
        >
          <label>
            New email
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
              Current password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </label>
          ) : null}
          <button disabled={busy}>Save email</button>
        </form>
      ) : null}

      <div className="row between wrap">
        <span>
          <b>Password</b>
          <br />
          <span className="muted">{hasPassword ? '••••••••••' : 'No password yet'}</span>
        </span>
        <button
          className="ghost"
          onClick={() => setSection(section === 'password' ? 'none' : 'password')}
        >
          {hasPassword ? 'Change password' : 'Set a password'}
        </button>
      </div>
      {section === 'password' ? (
        !me.email ? (
          <span className="muted small">
            Add an email first: you sign in with it and the password.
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
              }, 'Password saved. Other devices are signed out.');
            }}
          >
            {hasPassword ? (
              <label>
                Current password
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
              New password (at least 10 characters)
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
              Type the password again
              <input
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                aria-invalid={mismatch}
                onChange={(e) => setConfirm(e.target.value)}
              />
              {mismatch ? <span className="field-error">The passwords do not match.</span> : null}
            </label>
            <button disabled={busy || !password || password !== confirm}>Save password</button>
          </form>
        )
      ) : null}

      <div className="row between wrap">
        <span className="muted small">
          Lost a phone, or signed in on a shared computer? End every session.
        </span>
        <button
          className="ghost"
          onClick={async () => {
            if (!window.confirm('Sign out on every device, this one too?')) return;
            try {
              await post('/me/sign-out-everywhere', undefined, { org: null });
            } finally {
              await s.signOut();
            }
          }}
        >
          Sign out on all devices
        </button>
      </div>
    </section>
  );
}

interface TelegramStatus {
  available: boolean;
  connected: boolean;
  username?: string | null;
  botUsername?: string | null;
}

/** The same notifications in a Telegram chat (Bakery app: Telegram). */
export function TelegramSection() {
  const st = useLoad(() => get<TelegramStatus>('/me/telegram', { org: null }));
  const [err, setErr] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);

  async function connect() {
    setErr(null);
    // Open the window first so phone browsers do not block it, then point it at the bot.
    const win = window.open('', '_blank');
    try {
      const link = await post<{ url: string }>('/me/telegram/link', undefined, { org: null });
      if (win) win.location.href = link.url;
      else window.location.href = link.url;
      setWaiting(true);
      for (let i = 0; i < 40; i += 1) {
        await new Promise((r) => setTimeout(r, 3000));
        if ((await get<TelegramStatus>('/me/telegram', { org: null })).connected) break;
      }
    } catch (e) {
      win?.close();
      setErr(message(e));
    } finally {
      setWaiting(false);
      void st.reload();
    }
  }

  return (
    <section className="card stack" data-testid="telegram">
      <h2>Telegram</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Get your notifications in Telegram too: new tasks, orders, deliveries and reminders.
      </p>
      <ErrorNote error={err} />
      <Loaded state={st}>
        {(d) =>
          !d.available ? (
            <div className="empty">Telegram is not set up on this server yet.</div>
          ) : d.connected ? (
            <div className="row between wrap">
              <span className="pill ok">Connected{d.username ? ` as @${d.username}` : ''}</span>
              <button
                className="ghost"
                onClick={async () => {
                  setErr(null);
                  try {
                    await del('/me/telegram', { org: null });
                  } catch (e) {
                    setErr(message(e));
                  }
                  void st.reload();
                }}
              >
                Disconnect
              </button>
            </div>
          ) : (
            <div className="stack">
              <button onClick={() => void connect()} disabled={waiting}>
                {waiting ? 'Waiting for Telegram…' : 'Connect Telegram'}
              </button>
              <span className="muted small">
                Telegram opens @{d.botUsername}. Press Start there and come back.
              </span>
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
  latitude: number | null;
  longitude: number | null;
  radiusM: number;
  windowBeforeMin: number;
  windowAfterMin: number;
  version: number;
}

/** Arrival reminder and Start shift near the workplace (Bakery app: Workplace location). */
export function LocationSection() {
  const loc = useLoad(() => get<Location>('/organization/location'));
  const [form, setForm] = useState<{
    lat: string;
    lng: string;
    radius: number;
    before: number;
    after: number;
  } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const data = loc.data;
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
      loc.setData(
        await put<Location>('/organization/location', changes, { ifMatch: data.version }),
      );
      setForm(null);
      setMsg('Saved.');
    } catch (e) {
      setErr(message(e));
    }
  }

  return (
    <section className="card stack" data-testid="location">
      <h2>Workplace location</h2>
      <p className="muted small" style={{ margin: 0 }}>
        The phone app reminds employees “You came to work. Start shift” when they arrive within the
        radius before a planned shift. It never punches by itself, and employees’ locations are
        never stored.
      </p>
      <ErrorNote error={err} />
      {msg ? <div className="notice ok">{msg}</div> : null}
      <Loaded state={loc}>
        {(d) =>
          f ? (
            <>
              <Switch
                label="Arrival reminder on"
                checked={d.enabled}
                onChange={(on) => void save({ enabled: on })}
              />
              <Switch
                label={`Start shift only at the store (within ${d.radiusM} m)`}
                sub="The phone shares its position once when Start shift is pressed; it is not stored."
                checked={d.punchNeedsLocation}
                onChange={(on) => void save({ punchNeedsLocation: on })}
              />
              <div className="grid2">
                <label>
                  Latitude
                  <input
                    inputMode="decimal"
                    value={f.lat}
                    onChange={(e) => setForm({ ...f, lat: e.target.value })}
                  />
                </label>
                <label>
                  Longitude
                  <input
                    inputMode="decimal"
                    value={f.lng}
                    onChange={(e) => setForm({ ...f, lng: e.target.value })}
                  />
                </label>
                <label>
                  Radius (metres)
                  <input
                    type="number"
                    min={30}
                    max={1000}
                    value={f.radius}
                    onChange={(e) => setForm({ ...f, radius: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Remind from (minutes before the shift)
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={f.before}
                    onChange={(e) => setForm({ ...f, before: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Until (minutes after the start)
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
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    if (!navigator.geolocation)
                      return setMsg('This device cannot share its location.');
                    navigator.geolocation.getCurrentPosition(
                      (p) =>
                        setForm({
                          ...f,
                          lat: p.coords.latitude.toFixed(6),
                          lng: p.coords.longitude.toFixed(6),
                        }),
                      () => setMsg('Location was not shared. Type the coordinates instead.'),
                      { enableHighAccuracy: true, timeout: 10_000 },
                    );
                  }}
                >
                  Use this device’s location
                </button>
                <button
                  type="button"
                  disabled={!form}
                  onClick={() =>
                    void save({
                      latitude: f.lat.trim() === '' ? null : Number(f.lat),
                      longitude: f.lng.trim() === '' ? null : Number(f.lng),
                      radiusM: f.radius,
                      windowBeforeMin: f.before,
                      windowAfterMin: f.after,
                    })
                  }
                >
                  Save location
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
      <h2>Employee access</h2>
      <p className="muted small" style={{ margin: 0 }}>
        What employees may read. Employees never edit orders.
      </p>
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
      <h2>Admins who work shifts</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Employees always work shifts. Switch on an admin who also works: they appear in the shift
        editor and timesheets, and get a punch card and their own hours.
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
                  sub={m.user.id === me?.id ? '· You' : undefined}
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
