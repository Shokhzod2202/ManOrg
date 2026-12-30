'use client';
import { type FormEvent, useState } from 'react';
import { AiPrompt } from './ai-prompt';
import { ConfirmDialog } from './confirm-dialog';
import { DateField } from './date-field';
import { Icon } from './icons';
import { DOC_KINDS, type PartnerDoc as Doc } from '../lib/partner-docs';
import { DetailLines, DocRows, docKindLabel } from './shared-docs';
import { ErrorNote, FieldError, Loaded } from './ui';
import { supplierDetailsPrompt } from '../lib/ai-prompts';
import { get, patch, post } from '../lib/api';
import { mark, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

type Details = Record<
  'businessNumber' | 'representative' | 'address' | 'phone' | 'invoiceEmail',
  string | null
>;
interface Papers {
  details: Details;
  documents: Doc[];
  version: number;
}
const FIELDS: [keyof Details, string, string][] = [
  ['businessNumber', mark('Business registration number'), 'text'],
  ['representative', mark('Representative'), 'text'],
  ['address', mark('Address'), 'text'],
  ['phone', mark('Phone'), 'tel'],
  ['invoiceEmail', mark('Email for tax invoices'), 'email'],
];

/**
 * Decided 2026-12-29 (owner, issue 167): the Documents tab of a Manual supplier. The store fills in
 * its business details and files its documents; nobody else sees them.
 */
export function OwnSupplierDocs({ supplierId, name }: { supplierId: string; name: string }) {
  const at = `/market/custom-suppliers/${supplierId}`;
  const state = useLoad(() => get<Papers>(`${at}/documents`), [supplierId]);
  const [open, setOpen] = useState<'details' | 'add' | null>(null);
  const [removing, setRemoving] = useState<Doc | null>(null);
  const act = useAction();
  const done = () => {
    setOpen(null);
    setRemoving(null);
    void state.reload();
  };
  const remove = (d: Doc) =>
    void act
      .run(() => post(`${at}/documents/${d.id}/remove`))
      .then((r) => (r ? done() : setRemoving(null)));
  return (
    <Loaded state={state}>
      {(p) => (
        <div className="stack" data-testid="own-docs">
          <section className="card stack" data-testid="own-details">
            <div className="row between">
              <h2 style={{ margin: 0 }}>{t('Their business details')}</h2>
              <button
                type="button"
                className="ghost small-btn"
                onClick={() => setOpen(open === 'details' ? null : 'details')}
              >
                {open === 'details' ? t('Close') : t('Edit')}
              </button>
            </div>
            {open === 'details' ? (
              <DetailsForm at={at} p={p} onDone={done} />
            ) : (
              <DetailLines d={p.details} />
            )}
          </section>
          <section className="card stack">
            <div className="row between">
              <h2 style={{ margin: 0 }}>{t('Their documents')}</h2>
              <button
                type="button"
                className="ghost small-btn"
                onClick={() => setOpen(open === 'add' ? null : 'add')}
              >
                {open === 'add' ? t('Close') : t('Add document')}
              </button>
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              {t('Only your store sees these.')}
            </p>
            {open === 'add' ? <AddDocument at={at} onDone={done} /> : null}
            <ErrorNote error={act.error} />
            {p.documents.length ? (
              <DocRows docs={p.documents}>
                {(d) => (
                  <button type="button" className="link" onClick={() => setRemoving(d)}>
                    {t('Remove')}
                  </button>
                )}
              </DocRows>
            ) : (
              <div className="empty">
                {t('No documents yet. Add a halal certificate or business registration.')}
              </div>
            )}
          </section>
          <AiPrompt
            title={t('Fill in the details with your AI assistant')}
            intro={t(
              'It reads the business registration and fills in the details, after you agree.',
            )}
            prompt={supplierDetailsPrompt(name)}
            testId="supplier-details-prompt"
          />
          {removing ? (
            <ConfirmDialog
              title={t('Take {title} off this supplier?', { title: removing.title })}
              line={t('The file is kept, but it no longer shows here.')}
              confirmLabel={t('Remove')}
              busy={act.busy}
              onConfirm={() => remove(removing)}
              onCancel={() => setRemoving(null)}
            />
          ) : null}
        </div>
      )}
    </Loaded>
  );
}

function DetailsForm({ at, p, onDone }: { at: string; p: Papers; onDone: () => void }) {
  const [f, setF] = useState(
    () =>
      Object.fromEntries(FIELDS.map(([k]) => [k, p.details[k] ?? ''])) as Record<
        keyof Details,
        string
      >,
  );
  const act = useAction();
  const save = (e: FormEvent) => {
    e.preventDefault();
    void act
      .run(() => patch(`${at}/details`, f, { ifMatch: p.version }))
      .then((r) => r !== undefined && onDone());
  };
  return (
    <form className="form" onSubmit={save} data-testid="own-details-form">
      {FIELDS.map(([k, label, type]) => (
        <label key={k}>
          {t(label)}
          <input type={type} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          <FieldError fields={act.fields} name={k} />
        </label>
      ))}
      <ErrorNote error={act.error} />
      <button disabled={act.busy}>{t('Save')}</button>
    </form>
  );
}

function AddDocument({ at, onDone }: { at: string; onDone: () => void }) {
  const [kind, setKind] = useState<Doc['kind']>('halal_certificate');
  // The kind's name until something else is typed.
  const [title, setTitle] = useState<string | null>(null);
  const [validUntil, setValidUntil] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const act = useAction();
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    const form = new FormData();
    form.set('kind', kind);
    form.set('title', title ?? docKindLabel(kind));
    if (validUntil) form.set('validUntil', validUntil);
    form.set('file', file);
    void act.run(() => post(`${at}/documents`, form)).then((r) => r !== undefined && onDone());
  };
  return (
    <form className="form" onSubmit={save} data-testid="own-doc-form">
      <label>
        {t('Type')}
        <select value={kind} onChange={(e) => setKind(e.target.value as Doc['kind'])}>
          {DOC_KINDS.map(([v, label]) => (
            <option key={v} value={v}>
              {t(label)}
            </option>
          ))}
        </select>
      </label>
      <label className="btn ghost file-btn">
        <Icon name="doc" size={18} /> {file ? file.name : t('Choose a file (PDF or photo)')}
        <input
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <FieldError fields={act.fields} name="file" />
      <label>
        {t('Title')}
        <input
          required
          maxLength={120}
          value={title ?? docKindLabel(kind)}
          onChange={(e) => setTitle(e.target.value)}
        />
        <FieldError fields={act.fields} name="title" />
      </label>
      <label>
        {t('Valid until (optional)')}
        <DateField
          label={t('Valid until (optional)')}
          value={validUntil}
          onChange={setValidUntil}
        />
      </label>
      <ErrorNote error={act.error} />
      <button disabled={!file || act.busy}>{act.busy ? t('Saving…') : t('Save document')}</button>
    </form>
  );
}
