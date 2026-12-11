'use client';

import { type FormEvent, useRef, useState } from 'react';
import { confirmAction } from './confirm';
import { MoreMenu } from './menu';
import { Avatar, Empty, ErrorBox, Loading, PasswordInput } from './ui';
import { api, type ApiError, del, patch, post, put } from '../lib/api';
import { useSession } from '../lib/session';
import { useApi } from '../lib/use-api';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md ORG-2 to ORG-8): the parts of
 * Organization management that are new to the Bakery app. They use the same endpoints as the
 * store app; the server checks every call.
 */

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

export function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  async function run<R>(fn: () => Promise<R>): Promise<R | undefined> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e as ApiError);
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

interface NameChange {
  oldName: string;
  newName: string;
  changedBy: string;
  changedAt: string;
}

/** Name (ORG-2) and logo (ORG-3). Partners see a new name at once; earlier names are listed. */
export function NameAndLogo({ p, onSaved }: { p: Profile; onSaved: (p: Profile) => void }) {
  const s = useSession();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(p.name);
  const history = useApi<{ items: NameChange[] }>('/market/profile/name-history');
  const file = useRef<HTMLInputElement>(null);
  const r = useRun();

  async function save(e: FormEvent) {
    e.preventDefault();
    const next = await r.run(() =>
      put<Profile>('/market/profile/name', { name: name.trim() }, { ifMatch: p.version }),
    );
    if (!next) return;
    onSaved(next);
    setEditing(false);
    void history.reload();
    void s.reload();
  }
  async function upload(f: File) {
    const form = new FormData();
    form.append('file', f);
    const next = await r.run(() => api<Profile>('POST', '/market/profile/logo', { form }));
    if (next) onSaved(next);
  }

  return (
    <section className="card" data-testid="org-name">
      <div className="row between wrap">
        <div className="row" style={{ gap: 12 }}>
          <Avatar name={p.name} url={p.logoUrl} size={56} />
          <span>
            <h2 style={{ margin: 0 }}>{p.name}</h2>
            <span className="muted small">{t(p.typeLabel)}</span>
          </span>
        </div>
        {!editing ? (
          <button className="btn ghost" onClick={() => setEditing(true)}>
            {t('Change name')}
          </button>
        ) : null}
      </div>
      {editing ? (
        <form className="stack" onSubmit={save}>
          <label className="field">
            {t('New name')}
            <input
              value={name}
              required
              maxLength={120}
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <span className="muted small">
            {t('Stores and suppliers you trade with see the new name at once.')}
          </span>
          <div className="row">
            <button className="btn" disabled={r.busy || !name.trim() || name.trim() === p.name}>
              {t('Save')}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setName(p.name);
                setEditing(false);
              }}
            >
              {t('Cancel')}
            </button>
          </div>
        </form>
      ) : null}
      <div className="row wrap">
        <span className="muted small grow">
          {t('Your logo, shown round to the stores you supply and to your shoppers.')}
        </span>
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void upload(f);
          }}
        />
        <button className="btn ghost" disabled={r.busy} onClick={() => file.current?.click()}>
          {p.logoUrl ? t('Change logo') : t('Upload logo')}
        </button>
        {p.logoUrl ? (
          <button
            className="btn ghost"
            disabled={r.busy}
            onClick={async () => {
              const next = await r.run(() => del<Profile>('/market/profile/logo'));
              if (next) onSaved(next);
            }}
          >
            {t('Remove logo')}
          </button>
        ) : null}
      </div>
      {r.error ? <ErrorBox error={r.error} inlineFields /> : null}
      {history.data?.items.length ? (
        <details>
          <summary className="muted small">{t('Earlier names')}</summary>
          <ul className="small" data-testid="name-history">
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

/** Business details shared with trading partners (ORG-4). */
export function BusinessDetails({ p, onSaved }: { p: Profile; onSaved: (p: Profile) => void }) {
  const [f, setF] = useState({
    address: p.address ?? '',
    phone: p.phone ?? '',
    contactEmail: p.contactEmail ?? '',
    description: p.description ?? '',
    businessNumber: p.businessNumber ?? '',
    representative: p.representative ?? '',
    invoiceEmail: p.invoiceEmail ?? '',
  });
  const [saved, setSaved] = useState(false);
  const r = useRun();
  const field = (key: keyof typeof f, label: string, type = 'text') => (
    <label className="field">
      {t(label)}
      <input
        type={type}
        value={f[key]}
        onChange={(e) => {
          setSaved(false);
          setF({ ...f, [key]: e.target.value });
        }}
      />
    </label>
  );
  async function save(e: FormEvent) {
    e.preventDefault();
    const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]));
    const next = await r.run(() => patch<Profile>('/market/profile', body, { ifMatch: p.version }));
    if (next) {
      onSaved(next);
      setSaved(true);
    }
  }
  return (
    <form className="card stack" onSubmit={save} data-testid="profile">
      <h2>{t('Business details')}</h2>
      <span className="muted small">{t('Shown to the stores and suppliers you trade with.')}</span>
      {field('address', 'Address')}
      {field('phone', 'Phone', 'tel')}
      {field('contactEmail', 'Contact email', 'email')}
      {field('businessNumber', 'Business registration number')}
      {field('representative', 'Representative')}
      {field('invoiceEmail', 'Email for tax invoices', 'email')}
      <label className="field">
        {t('About')}
        <textarea
          rows={3}
          value={f.description}
          onChange={(e) => {
            setSaved(false);
            setF({ ...f, description: e.target.value });
          }}
        />
      </label>
      {r.error ? <ErrorBox error={r.error} inlineFields /> : null}
      <div className="row">
        <button className="btn" disabled={r.busy}>
          {t('Save')}
        </button>
        {saved ? <span className="muted small">{t('Saved.')}</span> : null}
      </div>
    </form>
  );
}

interface Doc {
  id: string;
  kind: 'business_registration' | 'halal_certificate' | 'other';
  title: string;
  validUntil: string | null;
  fileUrl: string;
}
const KINDS: [Doc['kind'], string][] = [
  ['business_registration', 'Business registration'],
  ['halal_certificate', 'Halal certificate'],
  ['other', 'Other document'],
];

/** Documents shared with every partner (ORG-6), as in the store app. */
export function Documents() {
  const docs = useApi<{ items: Doc[] }>('/market/documents');
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<Doc['kind']>('business_registration');
  const [title, setTitle] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [file, setFile] = useState<{ fileKey: string; name: string } | null>(null);
  const r = useRun();

  async function pick(picked: File | undefined) {
    if (!picked) return;
    const form = new FormData();
    form.set('file', picked);
    const up = await r.run(() =>
      api<{ fileKey: string }>('POST', '/market/document-files', { form }),
    );
    if (up) {
      setFile({ fileKey: up.fileKey, name: picked.name });
      if (!title) setTitle(t(KINDS.find(([k]) => k === kind)![1]));
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    const ok = await r.run(() =>
      post('/market/documents', {
        kind,
        title: title.trim(),
        fileKey: file.fileKey,
        validUntil: validUntil || null,
      }),
    );
    if (ok === undefined) return;
    setAdding(false);
    setFile(null);
    setTitle('');
    setValidUntil('');
    void docs.reload();
  }
  async function remove(d: Doc) {
    if (
      !(await confirmAction(
        t('Stop sharing {title}? Your partners will no longer see it.', { title: d.title }),
      ))
    )
      return;
    if ((await r.run(() => post(`/market/documents/${d.id}/remove`))) !== undefined)
      void docs.reload();
  }

  return (
    <section className="card stack" data-testid="my-documents">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{t('Your documents')}</h2>
        <button className="btn ghost" onClick={() => setAdding(!adding)}>
          {adding ? t('Close') : t('Add document')}
        </button>
      </div>
      <span className="muted small">
        {t('Every supplier and store you trade with sees these.')}
      </span>
      {adding ? (
        <form className="stack" onSubmit={save}>
          <label className="field">
            {t('Type')}
            <select value={kind} onChange={(e) => setKind(e.target.value as Doc['kind'])}>
              {KINDS.map(([v, label]) => (
                <option key={v} value={v}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
          <label className="btn ghost">
            {file ? file.name : t('Choose a file (PDF or photo)')}
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => void pick(e.target.files?.[0])}
            />
          </label>
          <label className="field">
            {t('Title')}
            <input value={title} required onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            {t('Valid until (optional)')}
            <input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </label>
          <button className="btn" disabled={!file || r.busy}>
            {t('Share document')}
          </button>
        </form>
      ) : null}
      {r.error ? <ErrorBox error={r.error} inlineFields /> : null}
      {docs.loading && !docs.data ? <Loading /> : null}
      {docs.error ? <ErrorBox error={docs.error} onRetry={() => void docs.reload()} /> : null}
      {docs.data && !docs.data.items.length ? (
        <Empty>
          {t('No documents yet. Add your business registration so partners can check it.')}
        </Empty>
      ) : null}
      {docs.data?.items.length ? (
        <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {docs.data.items.map((d) => (
            <li key={d.id} className="row between wrap">
              <a href={d.fileUrl} target="_blank" rel="noreferrer">
                {d.title}
              </a>
              <span className="muted small">
                {d.validUntil ? t('Valid until {date}', { date: d.validUntil }) : null}
              </span>
              <button className="btn ghost" onClick={() => void remove(d)}>
                {t('Remove')}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

interface Member {
  id: string;
  role: 'admin' | 'employee';
  owner: boolean;
  version: number;
  user: { id: string; name: string; email: string | null; avatarUrl?: string | null };
}

/**
 * Admins and owners (ORG-7, ORG-8). Owners make and remove admins and hand over ownership, with
 * their password again for ownership. Other admins see the list.
 */
export function Admins() {
  const s = useSession();
  const members = useApi<{ items: Member[] }>('/members');
  const isOwner = s.membership?.owner === true;
  const [handing, setHanding] = useState<{ m: Member; transfer: boolean } | null>(null);
  const [password, setPassword] = useState('');
  const r = useRun();

  async function confirmOwner(e: FormEvent) {
    e.preventDefault();
    if (!handing) return;
    const path = handing.transfer
      ? `/members/${handing.m.id}/transfer-ownership`
      : `/members/${handing.m.id}/owner`;
    if ((await r.run(() => post(path, { password }))) === undefined) return;
    setHanding(null);
    setPassword('');
    void members.reload();
    if (handing.transfer) void s.reload();
  }

  const people = [...(members.data?.items ?? [])].sort(
    (a, b) =>
      Number(b.owner) - Number(a.owner) || Number(b.role === 'admin') - Number(a.role === 'admin'),
  );
  return (
    <section className="card stack" id="admins" data-testid="admins">
      <h2>{t('Admins and owners')}</h2>
      <span className="muted small">
        {isOwner
          ? t('Owners make and remove admins. There is always at least one owner.')
          : t('Only an owner can change who is an admin or owner.')}
      </span>
      {r.error ? <ErrorBox error={r.error} inlineFields /> : null}
      {members.loading && !members.data ? <Loading /> : null}
      {members.error ? (
        <ErrorBox error={members.error} onRetry={() => void members.reload()} />
      ) : null}
      {people.map((m) => {
        const self = m.user.id === s.me?.id;
        return (
          <div key={m.id} className="row between wrap" data-testid="admin-row">
            <span className="row" style={{ gap: 10 }}>
              <Avatar name={m.user.name} url={m.user.avatarUrl} size={36} />
              <span>
                <b>
                  {m.user.name}
                  {self ? ` (${t('you')})` : ''}
                </b>
                <br />
                <span className="muted small">
                  {m.owner ? t('Owner') : m.role === 'admin' ? t('Admin') : t('Employee')}
                </span>
              </span>
            </span>
            {isOwner && !self && !m.owner ? (
              // Decided 2026-12-10 (owner): owner actions sit behind ⋯ so nobody is made an owner
              // by accident; the password confirm below still follows.
              <MoreMenu
                label={t('Actions for {name}', { name: m.user.name })}
                items={[
                  {
                    label: m.role === 'admin' ? t('Remove admin') : t('Make admin'),
                    onSelect: () =>
                      void r
                        .run(() =>
                          patch(
                            `/members/${m.id}`,
                            { role: m.role === 'admin' ? 'employee' : 'admin' },
                            { ifMatch: m.version },
                          ),
                        )
                        .then((ok) => {
                          if (ok !== undefined) void members.reload();
                        }),
                  },
                  {
                    label: t('Make owner'),
                    danger: true,
                    onSelect: () => setHanding({ m, transfer: false }),
                  },
                  {
                    label: t('Transfer ownership'),
                    danger: true,
                    onSelect: () => setHanding({ m, transfer: true }),
                  },
                ]}
              />
            ) : null}
          </div>
        );
      })}
      {handing ? (
        <form className="card stack" onSubmit={confirmOwner} data-testid="owner-confirm">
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
          <label className="field">
            {t('Your password')}
            <PasswordInput
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <div className="row">
            <button className="btn" disabled={r.busy || !password}>
              {handing.transfer ? t('Transfer ownership') : t('Make owner')}
            </button>
            <button
              type="button"
              className="btn ghost"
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
