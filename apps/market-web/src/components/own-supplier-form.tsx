'use client';
import { type ReactNode, useState } from 'react';
import { t } from '../lib/i18n';

/** Decided 2026-12-13 (owner): name, phone and a note for one of the store's own suppliers. */
export function SupplierForm({
  initial,
  busy,
  fields,
  onSave,
  onCancel,
  logo,
}: {
  initial?: { name: string; phone: string | null; note: string | null };
  busy: boolean;
  fields: Record<string, string[]>;
  onSave: (v: { name: string; phone: string | null; note: string | null }) => void;
  onCancel: () => void;
  /** The logo picker, once the supplier exists; it saves on its own. */
  logo?: ReactNode;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ name: name.trim(), phone: phone.trim() || null, note: note.trim() || null });
      }}
    >
      {logo}
      <label className="stack">
        <span className="field-label">{t('Supplier name')}</span>
        <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
        {fields.name?.[0] ? <span className="field-error">{fields.name[0]}</span> : null}
      </label>
      <label className="stack">
        <span className="field-label">{t('Phone (optional)')}</span>
        <input value={phone} maxLength={40} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <label className="stack">
        <span className="field-label">{t('Note (optional)')}</span>
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="row">
        <button type="submit" disabled={busy || !name.trim()}>
          {t('Save')}
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          {t('Cancel')}
        </button>
      </div>
    </form>
  );
}
