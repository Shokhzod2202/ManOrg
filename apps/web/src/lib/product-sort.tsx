'use client';

import { t } from './i18n';
import type { ProductSort, Sortable } from './product-order';
import { useSession } from './session';

export { type ProductSort, type Sortable, sortProducts } from './product-order';

/** The sorted list cut into runs of the same type, for headings in "by type". */
export function groupByType<T>(sorted: T[], key: (x: T) => Sortable) {
  const groups: { type: string | null; items: T[] }[] = [];
  for (const item of sorted) {
    const type = key(item).typeName;
    const last = groups.at(-1);
    if (last && last.type === type) last.items.push(item);
    else groups.push({ type, items: [item] });
  }
  return groups;
}

export function useProductSort(): [ProductSort, (mode: ProductSort) => void] {
  const s = useSession();
  const mode = (s.me?.preferences?.productSort ?? 'custom') as ProductSort;
  return [mode, (m) => void s.setProductSort(m).catch(() => undefined)];
}

export function SortPicker() {
  const [mode, setMode] = useProductSort();
  const options: [ProductSort, string][] = [
    ['custom', t('Custom order')],
    ['name', t('A to Z')],
    ['type', t('By type')],
  ];
  return (
    <div className="tabs" role="tablist" aria-label={t('Sort products')}>
      {options.map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={mode === value}
          className={mode === value ? 'on' : ''}
          onClick={() => setMode(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
