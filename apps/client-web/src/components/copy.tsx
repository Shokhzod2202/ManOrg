'use client';
import { useState } from 'react';
import { t } from '../lib/i18n';

/** Copies text to the clipboard, so a bank app can paste it; says "Copied" for a moment. */
export function CopyButton({
  text,
  label,
  testId,
}: {
  text: string;
  label: string;
  testId?: string;
}) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers: select-and-copy through a hidden field.
      const el = document.createElement('textarea');
      el.value = text;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand('copy');
      } catch {
        /* nothing more to try */
      }
      el.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <button type="button" className="ghost" onClick={() => void copy()} data-testid={testId}>
      {done ? t('Copied') : label}
    </button>
  );
}
