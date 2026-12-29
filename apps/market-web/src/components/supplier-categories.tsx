'use client';
import { type FormEvent, useState } from 'react';
import { patch, post } from '../lib/api';
import { manualSupplierCategoriesPrompt } from '../lib/ai-prompts';
import { count } from '../lib/format';
import { t } from '../lib/i18n';
import { type CatFilter, OTHER, type SupplierCategory } from '../lib/supplier-categories';
import { useAction } from '../lib/use-load';
import { AiPrompt } from './ai-prompt';
import { Icon } from './icons';
import { ErrorNote } from './ui';

/**
 * Decided 2026-12-29 (owner, issue 166): a Manual supplier's own categories as chips, like a
 * connected supplier's: All, each category that holds something, then Other. Nothing shows until
 * the supplier has a category.
 */
export function CategoryChips({
  cats,
  items,
  cat,
  onPick,
}: {
  cats: SupplierCategory[];
  items: { categoryId?: string | null }[];
  cat: CatFilter;
  onPick: (cat: CatFilter) => void;
}) {
  if (!cats.length) return null;
  const holds = new Map<string, number>();
  for (const i of items) {
    const key = i.categoryId ?? OTHER;
    holds.set(key, (holds.get(key) ?? 0) + 1);
  }
  const chip = (id: CatFilter, name: string, n: number) => (
    <button
      key={id}
      type="button"
      className={`chip-btn${cat === id ? ' on' : ''}`}
      aria-pressed={cat === id}
      onClick={() => onPick(cat === id ? '' : id)}
    >
      {name} <span className="chip-n">{n}</span>
    </button>
  );
  return (
    <div
      className="chip-scroll"
      role="group"
      aria-label={t('Category')}
      data-testid="own-supplier-cats"
    >
      {chip('', t('All'), items.length)}
      {cats.filter((c) => holds.has(c.id)).map((c) => chip(c.id, c.name, holds.get(c.id)!))}
      {holds.has(OTHER) ? chip(OTHER, t('Other'), holds.get(OTHER)!) : null}
    </div>
  );
}

/** The choices of a category for one item, or for many: Other first. */
export function CategoryOptions({ cats }: { cats: SupplierCategory[] }) {
  return (
    <>
      <option value={OTHER}>{t('Other')}</option>
      {cats.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </>
  );
}

/**
 * Decided 2026-12-29 (owner, issue 166): add, rename, move up and remove a Manual supplier's
 * categories. Folded away, since they are set once. Sorting a long list is a job for the store's
 * own assistant, so its prompt is here too.
 */
export function SupplierCategories({
  supplier,
  onChanged,
}: {
  supplier: {
    id: string;
    name: string;
    categories?: SupplierCategory[];
    items: { categoryId?: string | null; archived: boolean }[];
  };
  onChanged: () => void;
}) {
  const cats = supplier.categories ?? [];
  const act = useAction();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [rename, setRename] = useState('');
  const url = `/market/custom-suppliers/${supplier.id}/categories`;
  const holds = (id: string) =>
    supplier.items.filter((i) => !i.archived && i.categoryId === id).length;

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (await act.run(() => post(url, { name }))) {
      setName('');
      onChanged();
    }
  }
  async function change(c: SupplierCategory, body: Record<string, unknown>) {
    if (await act.run(() => patch(`${url}/${c.id}`, body, { ifMatch: c.version }))) {
      setEditing(null);
      onChanged();
    }
  }
  function remove(c: SupplierCategory) {
    const n = holds(c.id);
    if (
      n &&
      !window.confirm(
        t('Remove {name}? Its {n} items go to Other. Add the same name again to bring it back.', {
          name: c.name,
          n,
        }),
      )
    )
      return;
    void change(c, { archived: true });
  }

  return (
    <details className="card" data-testid="own-supplier-categories">
      <summary>
        <b>{t('Categories')}</b>{' '}
        <span className="muted small">
          {cats.length
            ? cats.map((c) => c.name).join(', ')
            : t('Drinks, Grocery… to find items fast when you order.')}
        </span>
      </summary>
      <div className="stack" style={{ marginTop: 8 }}>
        {cats.length ? (
          <div className="cat-list">
            {cats.map((c, at) =>
              editing === c.id ? (
                <form
                  key={c.id}
                  className="row"
                  style={{ gap: 6, flexWrap: 'nowrap' }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void change(c, { name: rename });
                  }}
                >
                  <input
                    value={rename}
                    maxLength={60}
                    onChange={(e) => setRename(e.target.value)}
                    aria-label={t('Category name')}
                    autoFocus
                  />
                  <button disabled={act.busy || !rename.trim()}>{t('Save')}</button>
                  <button type="button" className="ghost" onClick={() => setEditing(null)}>
                    {t('Cancel')}
                  </button>
                </form>
              ) : (
                <div key={c.id} className="cat-row">
                  <span className="grow">
                    <b>{c.name}</b>{' '}
                    <span className="muted small">{count(holds(c.id), 'item')}</span>
                  </span>
                  {at > 0 ? (
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={act.busy}
                      aria-label={t('Move {name} up', { name: c.name })}
                      onClick={() => void change(c, { sortOrder: at - 1 })}
                    >
                      <Icon name="up" size={18} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setEditing(c.id);
                      setRename(c.name);
                    }}
                  >
                    {t('Rename')}
                  </button>
                  <button
                    type="button"
                    className="link"
                    disabled={act.busy}
                    onClick={() => remove(c)}
                  >
                    {t('Remove')}
                  </button>
                </div>
              ),
            )}
          </div>
        ) : null}
        <form className="row" style={{ gap: 6, flexWrap: 'nowrap' }} onSubmit={add}>
          <input
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('e.g. Drinks')}
            aria-label={t('New category name')}
          />
          <button disabled={act.busy || !name.trim()} style={{ whiteSpace: 'nowrap' }}>
            {t('Add')}
          </button>
        </form>
        <span className="muted small">
          {t('Only for this supplier. Your own product categories stay as they are.')}
        </span>
        <ErrorNote error={act.error} />
        <AiPrompt
          title={t('Sort the list with your AI assistant')}
          intro={t('It puts every item of this supplier in a category, after you agree.')}
          prompt={manualSupplierCategoriesPrompt(supplier.name)}
          testId="supplier-categories-prompt"
        />
      </div>
    </details>
  );
}
