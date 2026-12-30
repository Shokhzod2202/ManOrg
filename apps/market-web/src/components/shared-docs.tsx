'use client';
import { type FormEvent, useState } from 'react';
import { DateField } from './date-field';
import { Icon } from './icons';
import { ErrorNote, FieldError, Loaded } from './ui';
import { get, post } from '../lib/api';
import { seoulDate, shortDate } from '../lib/format';
import { mark, t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useAction, useLoad } from '../lib/use-load';

export interface BusinessDetails {
  businessName: string;
  businessNumber: string | null;
  representative: string | null;
  address: string | null;
  phone: string | null;
  invoiceEmail: string | null;
}
export interface Doc {
  id: string;
  kind: 'business_registration' | 'halal_certificate' | 'other';
  title: string;
  validUntil: string | null;
  fileUrl: string;
  fileType: 'pdf' | 'image';
}
interface Change {
  id: string;
  details: BusinessDetails;
  status: 'pending' | 'accepted' | 'rejected';
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
}
interface Shared {
  role: 'seller' | 'buyer';
  partner: {
    id: string;
    name: string;
    typeLabel: string;
    address: string | null;
    phone: string | null;
    contactEmail: string | null;
    invoiceEmail: string | null;
    businessNumber: string | null;
    representative: string | null;
  };
  documents: Doc[];
  buyerDetails: BusinessDetails;
  buyerDetailsAccepted: boolean;
  changes: Change[];
}

export const DOC_KINDS: [Doc['kind'], string][] = [
  ['business_registration', mark('Business registration')],
  ['halal_certificate', mark('Halal certificate')],
  ['other', mark('Other document')],
];
export const docKindLabel = (k: Doc['kind']) => t(DOC_KINDS.find(([v]) => v === k)?.[1] ?? k);

const FIELDS: [keyof BusinessDetails, string][] = [
  ['businessName', mark('Business name')],
  ['businessNumber', mark('Business registration number')],
  ['representative', mark('Representative')],
  ['address', mark('Address')],
  ['phone', mark('Phone')],
  ['invoiceEmail', mark('Email for tax invoices')],
];

/** One line per detail that is filled in; empty ones are left out. */
export function DetailLines({ d }: { d: Partial<BusinessDetails> }) {
  const rows = FIELDS.filter(([k]) => d[k]);
  if (!rows.length) return <span className="muted small">{t('Nothing filled in yet.')}</span>;
  return (
    <dl className="detail-lines">
      {rows.map(([k, label]) => (
        <div key={k}>
          <dt>{t(label)}</dt>
          <dd>
            {k === 'phone' ? (
              <a href={`tel:${String(d[k]).replace(/[^\d+]/g, '')}`}>{d[k]}</a>
            ) : k === 'invoiceEmail' ? (
              <a href={`mailto:${d[k]}`}>{d[k]}</a>
            ) : (
              d[k]
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function DocRows({
  docs,
  children,
}: {
  docs: Doc[];
  children?: (d: Doc) => React.ReactNode;
}) {
  const today = seoulDate();
  return (
    <div className="list" style={{ padding: 0, border: 0, boxShadow: 'none' }}>
      {docs.map((d) => {
        const expired = d.validUntil !== null && d.validUntil < today;
        return (
          <div key={d.id} className="list-row" data-testid="document">
            <span className="ico">
              <Icon name="doc" />
            </span>
            <a className="grow" href={d.fileUrl} target="_blank" rel="noreferrer">
              <b>{d.title}</b>
              <span className={`small${expired ? ' bad-text' : ' muted'}`}>
                {d.title === docKindLabel(d.kind) ? t('Open file') : docKindLabel(d.kind)}
                {d.validUntil
                  ? ` · ${expired ? t('Expired {date}', { date: shortDate(d.validUntil) }) : t('Valid until {date}', { date: shortDate(d.validUntil) })}`
                  : ''}
              </span>
            </a>
            {children?.(d)}
          </div>
        );
      })}
    </div>
  );
}

/** This organization's own documents, which every trading partner sees. */
export function MyDocuments() {
  const state = useLoad(() => get<{ items: Doc[] }>('/market/documents'));
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({
    kind: 'business_registration' as Doc['kind'],
    title: '',
    validUntil: '',
  });
  const [file, setFile] = useState<{ fileKey: string; name: string } | null>(null);
  const act = useAction();
  const up = useAction();

  async function pick(picked: File | undefined) {
    if (!picked) return;
    const form = new FormData();
    form.set('file', picked);
    const r = await up.run(() => post<{ fileKey: string }>('/market/document-files', form));
    if (r) {
      setFile({ fileKey: r.fileKey, name: picked.name });
      if (!f.title) setF({ ...f, title: docKindLabel(f.kind) });
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    const r = await act.run(() =>
      post('/market/documents', {
        kind: f.kind,
        title: f.title,
        fileKey: file.fileKey,
        validUntil: f.validUntil || null,
      }),
    );
    if (!r) return;
    setAdding(false);
    setFile(null);
    setF({ kind: 'business_registration', title: '', validUntil: '' });
    void state.reload();
  }
  async function remove(d: Doc) {
    if (
      !window.confirm(
        t('Stop sharing {title}? Your partners will no longer see it.', { title: d.title }),
      )
    )
      return;
    if (await act.run(() => post(`/market/documents/${d.id}/remove`))) void state.reload();
  }

  return (
    <section className="card stack" data-testid="my-documents">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{t('Your documents')}</h2>
        <button type="button" className="ghost small-btn" onClick={() => setAdding(!adding)}>
          {adding ? t('Close') : t('Add document')}
        </button>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        {t('Every supplier and store you trade with sees these.')}
      </p>
      {adding ? (
        <form className="form" onSubmit={save}>
          <label>
            {t('Type')}
            <select
              value={f.kind}
              onChange={(e) => setF({ ...f, kind: e.target.value as Doc['kind'] })}
            >
              {DOC_KINDS.map(([v, label]) => (
                <option key={v} value={v}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
          <label className="btn ghost file-btn">
            <Icon name="doc" size={18} />{' '}
            {up.busy ? t('Uploading…') : file ? file.name : t('Choose a file (PDF or photo)')}
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => void pick(e.target.files?.[0])}
            />
          </label>
          <ErrorNote error={up.error} />
          <label>
            {t('Title')}
            <input
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
              required
            />
            <FieldError fields={act.fields} name="title" />
          </label>
          <label>
            {t('Valid until (optional)')}
            <DateField
              label={t('Valid until (optional)')}
              value={f.validUntil}
              onChange={(v) => setF({ ...f, validUntil: v })}
            />
          </label>
          <ErrorNote error={act.error} />
          <button disabled={!file || act.busy}>{t('Share document')}</button>
        </form>
      ) : null}
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('No documents yet. Add your business registration so partners can check it.')}
      >
        {(d) => (
          <DocRows docs={d.items}>
            {(doc) => (
              <button type="button" className="link" onClick={() => void remove(doc)}>
                {t('Remove')}
              </button>
            )}
          </DocRows>
        )}
      </Loaded>
    </section>
  );
}

function ChangeForm({
  partnerId,
  current,
  onDone,
}: {
  partnerId: string;
  current: BusinessDetails;
  onDone: () => void;
}) {
  const [f, setF] = useState<Record<keyof BusinessDetails, string>>({
    businessName: current.businessName,
    businessNumber: current.businessNumber ?? '',
    representative: current.representative ?? '',
    address: current.address ?? '',
    phone: current.phone ?? '',
    invoiceEmail: current.invoiceEmail ?? '',
  });
  const act = useAction();
  async function send(e: FormEvent) {
    e.preventDefault();
    const details = Object.fromEntries(
      FIELDS.map(([k]) => [k, k === 'businessName' ? f[k] : f[k].trim() || null]),
    );
    if (await act.run(() => post(`/market/partners/${partnerId}/detail-changes`, { details })))
      onDone();
  }
  return (
    <form className="form" onSubmit={send} data-testid="change-form">
      {FIELDS.map(([k, label]) => (
        <label key={k}>
          {t(label)}
          <input
            value={f[k]}
            type={k === 'invoiceEmail' ? 'email' : 'text'}
            required={k === 'businessName'}
            onChange={(e) => setF({ ...f, [k]: e.target.value })}
          />
          <FieldError fields={act.fields} name={`details.${k}`} />
        </label>
      ))}
      <ErrorNote error={act.error} />
      <button disabled={act.busy}>{t('Send for approval')}</button>
    </form>
  );
}

function Decide({ change, onDone }: { change: Change; onDone: () => void }) {
  const [note, setNote] = useState('');
  const act = useAction();
  const go = async (accept: boolean) => {
    if (
      await act.run(() =>
        post(`/market/detail-changes/${change.id}/decide`, { accept, note: note.trim() || null }),
      )
    )
      onDone();
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={t('Note to them (optional)')}
        aria-label={t('Note')}
      />
      <div className="row">
        <button disabled={act.busy} onClick={() => void go(true)}>
          {t('Accept')}
        </button>
        <button className="ghost" disabled={act.busy} onClick={() => void go(false)}>
          {t('Turn down')}
        </button>
      </div>
      <ErrorNote error={act.error} />
    </div>
  );
}

function StatusLine({ c }: { c: Change }) {
  const label =
    c.status === 'pending'
      ? t('Waiting since {date}', { date: shortDate(c.createdAt) })
      : c.status === 'accepted'
        ? t('Accepted {date}', { date: shortDate(c.decidedAt) })
        : t('Turned down {date}', { date: shortDate(c.decidedAt) });
  return (
    <span className="muted small">
      {label}
      {c.note ? ` · “${c.note}”` : ''}
    </span>
  );
}

/**
 * Decided 2026-12-08 (owner): Documents on a partner's page. Their contact details and documents;
 * the store's business details as the supplier uses them, which change only when the supplier
 * accepts a request; and this organization's own documents.
 */
export function SharedDocs({ partnerId }: { partnerId: string }) {
  const state = useLoad(() => get<Shared>(`/market/partners/${partnerId}/shared`), [partnerId]);
  const [changing, setChanging] = useState(false);
  // Decided 2026-12-26 (owner): a store's Manager reads these; the organization's own details and
  // documents are changed by its admins.
  const admin = useSession().org?.role === 'admin';
  const reload = () => {
    setChanging(false);
    void state.reload();
  };
  return (
    <div className="stack" data-testid="shared-docs">
      <Loaded state={state}>
        {(d) => {
          const p = d.partner;
          const pending = d.changes.find((c) => c.status === 'pending') ?? null;
          const lastDecided = d.changes.find((c) => c.status !== 'pending') ?? null;
          const buyer = d.role === 'buyer';
          return (
            <>
              <section className="card stack">
                <h2 style={{ margin: 0 }}>{buyer ? p.name : t('Their documents')}</h2>
                {/* The seller sees the store's details in the card below. */}
                {buyer ? (
                  <DetailLines
                    d={{
                      businessNumber: p.businessNumber,
                      representative: p.representative,
                      address: p.address,
                      phone: p.phone,
                      invoiceEmail: p.invoiceEmail ?? p.contactEmail,
                    }}
                  />
                ) : null}
                {d.documents.length ? (
                  <DocRows docs={d.documents} />
                ) : (
                  <span className="muted small">{t('No documents shared yet.')}</span>
                )}
              </section>

              <section className="card stack" data-testid="buyer-details">
                <div className="row between">
                  <h2 style={{ margin: 0 }}>
                    {buyer
                      ? t('Your details at {name}', { name: p.name })
                      : t('Their business details')}
                  </h2>
                  {buyer && !pending && admin ? (
                    <button
                      type="button"
                      className="ghost small-btn"
                      onClick={() => setChanging(!changing)}
                    >
                      {changing ? t('Close') : t('Apply for a change')}
                    </button>
                  ) : null}
                </div>
                <p className="muted small" style={{ margin: 0 }}>
                  {buyer
                    ? t(
                        '{name} uses these on invoices and tax invoices. Changes need their approval.',
                        {
                          name: p.name,
                        },
                      )
                    : t('You use these on invoices. They change only when you accept a request.')}
                </p>
                <DetailLines d={d.buyerDetails} />
                {changing && buyer ? (
                  <ChangeForm partnerId={partnerId} current={d.buyerDetails} onDone={reload} />
                ) : null}
                {pending ? (
                  <div className="notice" data-testid="pending-change">
                    <b>
                      {buyer ? t('Change waiting for approval') : t('They asked to change to:')}
                    </b>
                    <DetailLines d={pending.details} />
                    <StatusLine c={pending} />
                    {buyer ? null : <Decide change={pending} onDone={reload} />}
                  </div>
                ) : null}
                {!pending && lastDecided ? <StatusLine c={lastDecided} /> : null}
              </section>
            </>
          );
        }}
      </Loaded>
      {admin ? <MyDocuments /> : null}
    </div>
  );
}
