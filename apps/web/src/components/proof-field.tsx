'use client';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';

const OK = /^(image\/(jpeg|png|webp)|application\/pdf)$/;

/**
 * Owner, 2027-01-01: a copied picture or screenshot can be pasted as the proof of a payment. Paste
 * reads the clipboard; Ctrl+V works anywhere on the page. It goes into the same file input.
 */
export function ProofField({
  label,
  onFile,
  children,
}: {
  label: ReactNode;
  onFile: (f: File | null) => void;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [canPaste, setCanPaste] = useState(false);
  useEffect(() => setCanPaste(typeof navigator.clipboard?.read === 'function'), []);
  useEffect(() => () => void (picture && URL.revokeObjectURL(picture)), [picture]);

  const show = (f: File | null) => {
    setError(null);
    setPicture(f?.type.startsWith('image/') ? URL.createObjectURL(f) : null);
    onFile(f);
  };
  const put = (blob: Blob, name = `pasted.${blob.type.split('/')[1]!.replace('jpeg', 'jpg')}`) => {
    const file = new File([blob], name, { type: blob.type });
    const list = new DataTransfer();
    list.items.add(file);
    if (input.current) input.current.files = list.files;
    show(file);
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => OK.test(x.type));
      if (!f || e.defaultPrevented) return;
      e.preventDefault();
      put(f, f.name || undefined);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  });
  const paste = async () => {
    setError(null);
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((x) => OK.test(x));
        if (type) return put(await item.getType(type));
      }
      setError(t('No picture to paste. Copy a photo first, then tap Paste.'));
    } catch {
      setError(t('Could not read the clipboard. Allow pasting, or choose the files instead.'));
    }
  };
  return (
    <div className="proof-field">
      <label className="field">
        {label}
        <input
          ref={input}
          type="file"
          required
          accept="image/jpeg,image/png,image/webp,application/pdf"
          data-testid="proof-file"
          onChange={(e) => show(e.target.files?.[0] ?? null)}
        />
      </label>
      {canPaste ? (
        <button
          type="button"
          className="btn ghost"
          onClick={() => void paste()}
          data-testid="proof-paste"
        >
          {t('Paste')}
        </button>
      ) : null}
      {picture ? <img src={picture} alt="" data-testid="proof-picture" /> : null}
      {error ? (
        <span className="proof-error" role="alert">
          {error}
        </span>
      ) : null}
      {children}
    </div>
  );
}
