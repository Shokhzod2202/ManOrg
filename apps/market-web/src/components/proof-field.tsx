'use client';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';
import { clipboardPictures, pastedPictures, shrinkPicture } from '../lib/picture-files';

/**
 * Owner, 2027-01-01: a copied picture or screenshot can be pasted as the proof, instead of saving
 * it first and choosing the file. Paste reads the clipboard; Ctrl+V works anywhere on the page. The
 * pasted picture goes into the same file input, so the form checks and sends it as before.
 */
export function ProofField({
  label,
  required,
  onFile,
  children,
}: {
  label: string;
  required?: boolean;
  onFile: (f: File | null) => void;
  /** The server's answer about this field. */
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Until the page runs, and where the browser cannot read it, there is nothing to press.
  const [canPaste, setCanPaste] = useState(false);
  useEffect(() => setCanPaste(typeof navigator.clipboard?.read === 'function'), []);
  useEffect(() => () => void (picture && URL.revokeObjectURL(picture)), [picture]);

  const show = (f: File | null) => {
    setError(null);
    setPicture(f?.type.startsWith('image/') ? URL.createObjectURL(f) : null);
    onFile(f);
  };
  const put = async (p: { name: string; blob: Blob }) => {
    const pic = p.blob.type.startsWith('image/') ? await shrinkPicture(p) : p;
    const file = new File([pic.blob], pic.name, { type: pic.blob.type });
    const list = new DataTransfer();
    list.items.add(file);
    if (input.current) input.current.files = list.files;
    show(file);
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      // With two such fields on a page, the first one takes it.
      if (e.defaultPrevented) return;
      const pdf = [...(e.clipboardData?.files ?? [])].find((f) => f.type === 'application/pdf');
      const found = pastedPictures(e.clipboardData)[0] ?? (pdf && { name: pdf.name, blob: pdf });
      if (!found) return;
      e.preventDefault();
      void put(found);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  });
  const paste = async () => {
    setError(null);
    try {
      const [p] = await clipboardPictures();
      if (p) await put(p);
      else setError(t('No picture to paste. Copy a photo first, then tap Paste.'));
    } catch {
      setError(t('Could not read the clipboard. Allow pasting, or choose the files instead.'));
    }
  };

  return (
    <div className="proof-field">
      <label>
        {label}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          required={required}
          data-testid="proof-file"
          onChange={(e) => show(e.target.files?.[0] ?? null)}
        />
      </label>
      {canPaste ? (
        <button
          type="button"
          className="ghost"
          onClick={() => void paste()}
          data-testid="proof-paste"
        >
          {t('Paste')}
        </button>
      ) : null}
      {picture ? <img src={picture} alt="" data-testid="proof-picture" /> : null}
      {error ? (
        <span className="field-error" role="alert">
          {error}
        </span>
      ) : null}
      {children}
    </div>
  );
}
