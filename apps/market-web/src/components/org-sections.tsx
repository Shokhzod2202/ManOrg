'use client';
import { MoreMenu } from './more-menu';
import { type FormEvent, useRef, useState } from 'react';
import { Avatar } from './settings-sections';
import { ErrorNote, Loaded } from './ui';
import { del, get, patch, post, put } from '../lib/api';
import { useSession } from '../lib/session';
import { useAction, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

export interface Profile {
  name: string;
  typeLabel: string;
  address: string | null;
  phone: string | null;
  contactEmail: string | null;
  description: string | null;
  directoryListed: boolean;
  businessNumber: string | null;
  representative: string | null;
  invoiceEmail: string | null;
  logoUrl: string | null;
  version: number;
}

/**
 * Decided 2026-12-10 (owner): the organization's logo. Stores see it round in their Suppliers list
 * and clients see it at the top of the client app.
 */
export function LogoPicker({ p, onSaved }: { p: Profile; onSaved: (p: Profile) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const act = useAction();
  return (
    <div className="row wrap" style={{ gap: 14 }} data-testid="logo">
      <Avatar name={p.name} url={p.logoUrl} size={64} />
      <span className="grow stack" style={{ gap: 6 }}>
        <span className="muted small">
          {t('Your logo, shown round to the stores you supply and to your shoppers.')}
        </span>
        <span className="row wrap">
          <input
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            data-testid="logo-file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const form = new FormData();
              form.append('file', f);
              void act
                .run(() => post<Profile>('/market/profile/logo', form))
                .then((r) => {
                  if (r) onSaved(r);
                });
            }}
          />
          <button
            type="button"
            className="ghost"
            disabled={act.busy}
            onClick={() => file.current?.click()}
          >
            {p.logoUrl ? t('Change logo') : t('Upload logo')}
          </button>
          {p.logoUrl ? (
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() =>
                void act
                  .run(() => del<Profile>('/market/profile/logo'))
                  .then((r) => {
                    if (r) onSaved(r);
                  })
              }
            >
              {t('Remove logo')}
            </button>
          ) : null}
        </span>
        <ErrorNote error={act.error} />
      </span>
    </div>
  );
}

export function ProfileForm({ p, onSaved }: { p: Profile; onSaved: (p: Profile) => void }) {
  const { org } = useSession();
  const [f, setF] = useState({
    address: p.address ?? '',
    phone: p.phone ?? '',
    contactEmail: p.contactEmail ?? '',
    description: p.description ?? '',
    directoryListed: p.directoryListed,
    businessNumber: p.businessNumber ?? '',
    representative: p.representative ?? '',
    invoiceEmail: p.invoiceEmail ?? '',
  });
  const act = useAction();
  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      patch<Profile>(
        '/market/profile',
        {
          address: f.address || null,
          phone: f.phone || null,
          contactEmail: f.contactEmail || null,
          description: f.description || null,
          directoryListed: f.directoryListed,
          businessNumber: f.businessNumber || null,
          representative: f.representative || null,
          invoiceEmail: f.invoiceEmail || null,
        },
        { ifMatch: p.version },
      ),
    );
    if (r) onSaved(r);
  }
  return (
    <form className="card form" onSubmit={save} data-testid="profile">
      <h2>{t('Business details')}</h2>
      <div className="row">
        <label>
          {t('Address')}
          <input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        </label>
        <label>
          {t('Phone')}
          <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </label>
        <label>
          {t('Contact email')}
          <input
            type="email"
            value={f.contactEmail}
            onChange={(e) => setF({ ...f, contactEmail: e.target.value })}
          />
        </label>
      </div>
      {/* Decided 2026-12-08 (owner): shown to trading partners under Documents. */}
      <div className="row">
        <label>
          {t('Business registration number')}
          <input
            value={f.businessNumber}
            onChange={(e) => setF({ ...f, businessNumber: e.target.value })}
            placeholder="123-45-67890"
            inputMode="numeric"
          />
        </label>
        <label>
          {t('Representative')}
          <input
            value={f.representative}
            onChange={(e) => setF({ ...f, representative: e.target.value })}
          />
        </label>
        <label>
          {t('Email for tax invoices')}
          <input
            type="email"
            value={f.invoiceEmail}
            onChange={(e) => setF({ ...f, invoiceEmail: e.target.value })}
          />
        </label>
      </div>
      <label>
        {t('About')}
        <textarea
          rows={3}
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
      </label>
      {org?.organization.type === 'distributor' ? (
        <label className="check">
          <input
            type="checkbox"
            checked={f.directoryListed}
            onChange={(e) => setF({ ...f, directoryListed: e.target.checked })}
          />
          {t('List us in the distributor directory so stores can find us')}
        </label>
      ) : null}
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy}>{t('Save')}</button>
      </div>
    </form>
  );
}

interface NameChange {
  oldName: string;
  newName: string;
  changedBy: string;
  changedAt: string;
}

/**
 * Decided 2026-12-10 (owner, ORG-2, ORG-3): the organization's name and logo. Partners see a new
 * name at once; earlier names stay listed with who changed them.
 */
export function NameAndLogoSection({ p, onSaved }: { p: Profile; onSaved: (p: Profile) => void }) {
  const [name, setName] = useState(p.name);
  const [editing, setEditing] = useState(false);
  const history = useLoad(() => get<{ items: NameChange[] }>('/market/profile/name-history'));
  const act = useAction();
  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      put<Profile>('/market/profile/name', { name: name.trim() }, { ifMatch: p.version }),
    );
    if (r) {
      onSaved(r);
      setEditing(false);
      void history.reload();
    }
  }
  return (
    <section className="card stack" data-testid="org-name">
      <div className="row between wrap">
        <span>
          <h2 style={{ margin: 0 }}>{p.name}</h2>
          <span className="muted small">{t(p.typeLabel)}</span>
        </span>
        {!editing ? (
          <button type="button" className="ghost" onClick={() => setEditing(true)}>
            {t('Change name')}
          </button>
        ) : null}
      </div>
      {editing ? (
        <form className="row wrap" style={{ alignItems: 'flex-end' }} onSubmit={save}>
          <label style={{ flex: 1, minWidth: 200 }}>
            {t('New name')}
            <input
              value={name}
              required
              maxLength={120}
              autoFocus
              data-testid="org-name-input"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button disabled={act.busy || !name.trim() || name.trim() === p.name}>{t('Save')}</button>
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setName(p.name);
              setEditing(false);
            }}
          >
            {t('Cancel')}
          </button>
        </form>
      ) : null}
      {editing ? (
        <span className="muted small">
          {t('Stores and suppliers you trade with see the new name at once.')}
        </span>
      ) : null}
      <ErrorNote error={act.error} />
      <LogoPicker p={p} onSaved={onSaved} />
      {history.data?.items.length ? (
        <details>
          <summary className="muted small">{t('Earlier names')}</summary>
          <ul className="plain small" data-testid="name-history">
            {history.data.items.map((h) => (
              <li key={h.changedAt}>
                {t('{old} → {new}, by {who} on {date}', {
                  old: h.oldName,
                  new: h.newName,
                  who: h.changedBy,
                  date: new Date(h.changedAt).toLocaleDateString(),
                })}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

interface Member {
  id: string;
  role: 'admin' | 'employee';
  manager?: boolean;
  owner: boolean;
  version: number;
  user: { id: string; name: string; email: string | null };
}

/**
 * Decided 2026-12-10 (owner, ORG-7, ORG-8): who runs the organization. Owners make and remove
 * admins, share ownership or hand it over; both ownership steps ask for the password again.
 * Other admins see the list. The server checks every step.
 */
export function AdminsSection() {
  const { org, me, reloadMe } = useSession();
  const list = useLoad(() => get<{ items: Member[] }>('/members'));
  const act = useAction();
  const isOwner = org?.owner === true;
  const [handing, setHanding] = useState<{ m: Member; transfer: boolean } | null>(null);
  const [password, setPassword] = useState('');

  async function confirmOwner(e: FormEvent) {
    e.preventDefault();
    if (!handing) return;
    const path = handing.transfer
      ? `/members/${handing.m.id}/transfer-ownership`
      : `/members/${handing.m.id}/owner`;
    const ok = await act.run(() => post(path, { password }));
    if (ok !== undefined) {
      setHanding(null);
      setPassword('');
      void list.reload();
      if (handing.transfer) void reloadMe();
    }
  }

  return (
    <section className="card stack" data-testid="admins">
      <h2>{t('Admins and owners')}</h2>
      <span className="muted small">
        {isOwner
          ? t('Owners make and remove admins. There is always at least one owner.')
          : t('Only an owner can change who is an admin or owner.')}
      </span>
      <ErrorNote error={act.error} />
      <Loaded state={list}>
        {(d) => {
          const active = d.items;
          const people = [...active].sort(
            (a, b) =>
              Number(b.owner) - Number(a.owner) ||
              Number(b.role === 'admin') - Number(a.role === 'admin'),
          );
          return (
            <div className="list">
              {people.map((m) => {
                const self = m.user.id === me?.id;
                return (
                  <div key={m.id} className="list-row" data-testid="admin-row">
                    <Avatar name={m.user.name} size={36} />
                    <span className="grow">
                      <b>
                        {m.user.name}
                        {self ? ` (${t('you')})` : ''}
                      </b>
                      <span className="muted small">
                        {m.owner
                          ? t('Owner')
                          : m.role === 'admin'
                            ? t('Admin')
                            : m.manager
                              ? t('Manager')
                              : t('Staff')}
                      </span>
                    </span>
                    {isOwner && !self && !m.owner ? (
                      <MoreMenu
                        testId="admin-more"
                        label={t('Actions for {name}', { name: m.user.name })}
                        items={[
                          {
                            label: m.role === 'admin' ? t('Remove admin') : t('Make admin'),
                            disabled: act.busy,
                            onSelect: () =>
                              void act
                                .run(() =>
                                  patch(
                                    `/members/${m.id}`,
                                    { role: m.role === 'admin' ? 'employee' : 'admin' },
                                    { ifMatch: m.version },
                                  ),
                                )
                                .then(() => list.reload()),
                          },
                          {
                            label: t('Make owner'),
                            danger: true,
                            onSelect: () => setHanding({ m, transfer: false }),
                          },
                          {
                            label: t('Transfer ownership'),
                            danger: true,
                            testId: 'transfer-owner',
                            onSelect: () => setHanding({ m, transfer: true }),
                          },
                        ]}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        }}
      </Loaded>
      {handing ? (
        <form
          className="card stack confirm-box"
          onSubmit={confirmOwner}
          data-testid="owner-confirm"
        >
          <b>
            {handing.transfer
              ? t('Hand ownership to {name}?', { name: handing.m.user.name })
              : t('Make {name} an owner too?', { name: handing.m.user.name })}
          </b>
          <span className="small">
            {handing.transfer
              ? t(
                  '{name} becomes the owner. You stay an admin and can no longer change owners or admins.',
                  { name: handing.m.user.name },
                )
              : t(
                  'Owners can change admins and owners. For 3 days you can undo this from the People page.',
                )}
          </span>
          <label>
            {t('Your password')}
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <div className="row">
            <button disabled={act.busy || !password}>
              {handing.transfer ? t('Transfer ownership') : t('Make owner')}
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                setHanding(null);
                setPassword('');
              }}
            >
              {t('Cancel')}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
