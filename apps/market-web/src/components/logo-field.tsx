'use client';
import { useRef } from 'react';
import { Avatar } from './settings-sections';
import { ErrorNote } from './ui';
import { del, post } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';

/**
 * A logo shown round, with Upload, Change and Remove: the organization's own, or the one a store
 * gives a Manual supplier (decided 2026-12-26, owner). It saves at once; `path` takes the picture
 * (POST) and takes it off (DELETE).
 */
export function LogoField<T>({
  name,
  url,
  hint,
  path,
  onSaved,
}: {
  name: string;
  url: string | null | undefined;
  hint: string;
  path: string;
  onSaved: (saved: T) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const act = useAction();
  return (
    <div className="row wrap" style={{ gap: 14 }} data-testid="logo">
      <Avatar name={name} url={url} size={64} />
      <span className="grow stack" style={{ gap: 6 }}>
        <span className="muted small">{hint}</span>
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
                .run(() => post<T>(path, form))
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
            {url ? t('Change logo') : t('Upload logo')}
          </button>
          {url ? (
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() =>
                void act
                  .run(() => del<T>(path))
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
