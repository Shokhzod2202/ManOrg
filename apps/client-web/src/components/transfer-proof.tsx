'use client';
import { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-10 (owner): "I have sent it" needs a screenshot or receipt of the transfer.
 * The person pastes it (a copied screenshot), chooses it from photos or files, or drops it on a
 * computer. A large photo is redrawn as a JPEG in the browser so it uploads quickly; the server
 * still checks the file itself (picture or PDF, 10 MB).
 */
export interface ProofFile {
  blob: Blob;
  name: string;
}

export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
const OK_TYPES = /^(image\/(jpeg|png|webp)|application\/pdf)$/;

/** The multipart body for "I have sent it": the sender name and the proof file. */
export function proofForm(p: ProofFile, senderName: string): FormData {
  const form = new FormData();
  form.set('senderName', senderName.trim());
  form.set('proof', p.blob, p.name);
  return form;
}

/**
 * Decided 2026-12-10 (owner): the name the client's bank shows on the transfer, so staff can find
 * it in the bank app. Opens on the name used last (a smart default) and says so.
 */
export function SenderName({
  value,
  onChange,
  remembered,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  remembered: string;
  disabled?: boolean;
}) {
  return (
    <label className="sender-name">
      <span>{t('Name on your transfer')}</span>
      <input
        value={value}
        maxLength={60}
        autoComplete="name"
        placeholder={t('e.g. KIM MINJUN')}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        data-testid="sender-name"
      />
      <span className="muted small">
        {remembered && value === remembered
          ? t('From your last transfer. Change it if your bank shows another name.')
          : t('As your bank shows it to the store. We remember it for next time.')}
      </span>
    </label>
  );
}

/** Pictures over 3 MB or in another format (HEIC) become a JPEG of at most 2000 px a side. */
export async function shrinkProof(p: ProofFile): Promise<ProofFile> {
  const fits = p.blob.size <= 3 * 1024 * 1024 && OK_TYPES.test(p.blob.type);
  if (fits || p.blob.type === 'application/pdf') return p;
  if (typeof createImageBitmap === 'undefined') return p;
  try {
    const img = await createImageBitmap(p.blob);
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    return blob ? { blob, name: p.name.replace(/\.[^.]+$/, '') + '.jpg' } : p;
  } catch {
    return p;
  }
}

function fromFile(f: File | Blob, fallback: string): ProofFile {
  const name = f instanceof File && f.name ? f.name : fallback;
  return { blob: f, name };
}

export function TransferProof({
  value,
  onChange,
  disabled,
  hint,
}: {
  value: ProofFile | null;
  onChange: (p: ProofFile | null) => void;
  disabled?: boolean;
  hint: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!value || value.blob.type === 'application/pdf') {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(value.blob);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);

  const take = async (f: Blob | null | undefined, name: string) => {
    setError(null);
    if (!f) return;
    if (!/^image\//.test(f.type) && f.type !== 'application/pdf') {
      setError(t('Use a screenshot (picture) or a PDF receipt.'));
      return;
    }
    setBusy(true);
    try {
      const p = await shrinkProof(fromFile(f, name));
      if (p.blob.size > MAX_PROOF_BYTES) {
        setError(t('Use a file of at most 10 MB.'));
        return;
      }
      onChange(p);
    } finally {
      setBusy(false);
    }
  };

  // Ctrl+V / Paste anywhere on the page while no proof is chosen yet.
  useEffect(() => {
    if (disabled) return;
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find(
        (i) => i.kind === 'file' && (/^image\//.test(i.type) || i.type === 'application/pdf'),
      );
      if (!item) return;
      e.preventDefault();
      void take(item.getAsFile(), 'transfer-screenshot.png');
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  });

  const paste = async () => {
    setError(null);
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((x) => /^image\//.test(x));
        if (type) {
          await take(await item.getType(type), 'transfer-screenshot.png');
          return;
        }
      }
      setError(t('No picture to paste. Take a screenshot in your bank app and copy it first.'));
    } catch {
      setError(t('Could not read the clipboard. Choose the screenshot instead.'));
    }
  };

  if (value) {
    return (
      <div className="proof-chosen" data-testid="proof-chosen">
        {preview ? (
          <img src={preview} alt={t('Transfer screenshot')} />
        ) : (
          <span className="proof-pdf" aria-hidden>
            PDF
          </span>
        )}
        <span className="proof-meta">
          <strong>✓ {t('Proof added')}</strong>
          <span className="muted small">{value.name}</span>
        </span>
        <button
          type="button"
          className="ghost small"
          disabled={disabled}
          onClick={() => onChange(null)}
          data-testid="proof-remove"
        >
          {t('Change')}
        </button>
      </div>
    );
  }

  return (
    <div
      className={`proof-drop${over ? ' over' : ''}`}
      data-testid="proof-drop"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void take(e.dataTransfer.files[0], 'transfer-screenshot');
      }}
    >
      <strong>{t('Add a screenshot of the transfer')}</strong>
      <span className="muted small">{hint}</span>
      <div className="proof-actions">
        <button
          type="button"
          onClick={() => void paste()}
          disabled={disabled || busy}
          data-testid="proof-paste"
        >
          {t('Paste')}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={() => input.current?.click()}
          disabled={disabled || busy}
          data-testid="proof-choose"
        >
          {t('Choose')}
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf"
        hidden
        data-testid="proof-input"
        onChange={(e) => {
          void take(e.target.files?.[0], 'transfer-screenshot');
          e.target.value = '';
        }}
      />
      {busy ? <span className="muted small">{t('Loading…')}</span> : null}
      {error ? <span className="field-error">{error}</span> : null}
    </div>
  );
}
