'use client';

import { useEffect, useRef, useState } from 'react';
import { type ApiError, del, patch, post, type Schemas } from '../../lib/api';
import { t } from '../../lib/i18n';
import { refreshApi, useApi } from '../../lib/use-api';
import { confirmAction } from '../confirm';
import { ErrorBox } from '../ui';

export type Source = Schemas['IngredientSource'];

/** Decided 2026-11-29: the colours offered for a place (any colour can be picked too). */
export const PALETTE = [
  '#2563eb',
  '#16a34a',
  '#ea580c',
  '#9333ea',
  '#0d9488',
  '#dc2626',
  '#ca8a04',
  '#db2777',
  '#64748b',
];

/** A place as a small coloured chip. */
export function SourceChip({
  s,
  onRemove,
}: {
  s: { name: string; color: string };
  onRemove?: () => void;
}) {
  return (
    <span className="src-chip" style={{ ['--c' as string]: s.color }}>
      {s.name}
      {onRemove ? (
        <button
          type="button"
          aria-label={t('Remove {name}', { name: s.name })}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          ✕
        </button>
      ) : null}
    </span>
  );
}

/**
 * Decided 2026-11-29: "Where it is bought" picks one or more places from a searchable list;
 * admins add a new one by typing it, and manage the list (rename, colour, delete).
 */
export function SourcePicker({
  value,
  onChange,
  canManage,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  canManage: boolean;
}) {
  const { data, reload } = useApi<{ items: Source[] }>('/ingredient-sources');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const all = data?.items ?? [];
  const chosen = value.flatMap((id) => all.filter((s) => s.id === id));
  const query = q.trim().toLowerCase();
  const options = all.filter((s) => !value.includes(s.id) && s.name.toLowerCase().includes(query));
  const exact = all.some((s) => s.name.toLowerCase() === query);
  const canAdd = canManage && Boolean(query) && !exact;

  function pick(id: string) {
    onChange([...value, id]);
    setQ('');
    input.current?.focus();
  }
  async function add() {
    setErr(null);
    try {
      const s = await post<Source>('/ingredient-sources', { name: q.trim() });
      // The list first, so the new place shows as a chip at once.
      await reload();
      pick(s.id);
      refreshApi('/ingredient-sources');
    } catch (e) {
      setErr(e as ApiError);
    }
  }

  return (
    <div className="src-picker" ref={box}>
      <div
        className={open ? 'src-box on' : 'src-box'}
        onClick={() => {
          setOpen(true);
          input.current?.focus();
        }}
      >
        {chosen.map((s) => (
          <SourceChip key={s.id} s={s} onRemove={() => onChange(value.filter((x) => x !== s.id))} />
        ))}
        <input
          ref={input}
          value={q}
          aria-label={t('Where it is bought')}
          placeholder={chosen.length ? t('Add another…') : t('Search or add a place…')}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (options[0]) pick(options[0].id);
              else if (canAdd) void add();
            } else if (e.key === 'Backspace' && !q && value.length) {
              onChange(value.slice(0, -1));
            } else if (e.key === 'Escape') setOpen(false);
          }}
        />
      </div>
      {open ? (
        <div className="src-menu" role="listbox" aria-label={t('Places')}>
          {options.map((s) => (
            <button
              key={s.id}
              type="button"
              role="option"
              aria-selected={false}
              onClick={() => pick(s.id)}
            >
              <SourceChip s={s} />
            </button>
          ))}
          {canAdd ? (
            <button type="button" className="src-add" onClick={() => void add()}>
              {t('+ Add “{name}”', { name: q.trim() })}
            </button>
          ) : null}
          {!options.length && !canAdd ? (
            <span className="muted small" style={{ padding: '8px 10px' }}>
              {all.length ? t('No more places.') : t('No places yet.')}
            </span>
          ) : null}
        </div>
      ) : null}
      <ErrorBox error={err} />
      {canManage ? (
        <button type="button" className="link-btn small" onClick={() => setManage(!manage)}>
          {manage ? t('Done managing places') : t('Manage places')}
        </button>
      ) : null}
      {manage ? <ManagePlaces items={all} /> : null}
    </div>
  );
}

/** Decided 2026-11-29: rename, recolour or delete places; changes show on every ingredient. */
function ManagePlaces({ items }: { items: Source[] }) {
  const [err, setErr] = useState<ApiError | null>(null);
  const [colorFor, setColorFor] = useState<string | null>(null);
  async function save(s: Source, body: { name?: string; color?: string }) {
    setErr(null);
    try {
      await patch(`/ingredient-sources/${s.id}`, body);
      refreshApi('/ingredient-sources', '/ingredients');
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  async function remove(s: Source) {
    const ok = await confirmAction(t('Delete the place “{name}”?', { name: s.name }), {
      detail: t('It is taken off every ingredient bought there.'),
      confirmLabel: t('Delete place'),
      danger: true,
    });
    if (!ok) return;
    setErr(null);
    try {
      await del(`/ingredient-sources/${s.id}`);
      refreshApi('/ingredient-sources', '/ingredients');
    } catch (e) {
      setErr(e as ApiError);
    }
  }
  return (
    <div className="src-manage" data-testid="manage-places">
      <ErrorBox error={err} />
      {items.map((s) => (
        <div key={s.id} className="src-row">
          <button
            type="button"
            className="src-swatch"
            style={{ background: s.color }}
            aria-label={t('Colour of {name}', { name: s.name })}
            onClick={() => setColorFor(colorFor === s.id ? null : s.id)}
          />
          <input
            className="input"
            defaultValue={s.name}
            maxLength={80}
            aria-label={t('Name of {name}', { name: s.name })}
            onBlur={(e) => {
              const next = e.target.value.trim();
              if (next && next !== s.name) void save(s, { name: next });
              else e.target.value = s.name;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
          <button
            type="button"
            className="btn ghost small-btn"
            aria-label={t('Delete {name}', { name: s.name })}
            onClick={() => void remove(s)}
          >
            ✕
          </button>
          {colorFor === s.id ? (
            <div className="src-palette">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={c === s.color ? 'src-swatch on' : 'src-swatch'}
                  style={{ background: c }}
                  aria-label={c}
                  onClick={() => {
                    setColorFor(null);
                    void save(s, { color: c });
                  }}
                />
              ))}
              <input
                type="color"
                value={s.color}
                aria-label={t('Any colour')}
                onChange={(e) => void save(s, { color: e.target.value })}
              />
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
