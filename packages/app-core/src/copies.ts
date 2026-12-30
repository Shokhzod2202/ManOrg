/**
 * The last copy of what a screen showed, so lists open at once and without a signal (decided
 * 2026-12-29, native apps plan). A copy belongs to one person and one organization, and signing out
 * removes every copy, so a shared phone never shows one person's data to the next.
 */
export interface CopyRow {
  value: string;
  savedAt: number;
}
export interface CopyStore {
  read(key: string): Promise<CopyRow | null>;
  write(key: string, row: CopyRow): Promise<void>;
  clear(): Promise<void>;
}

export interface Copy<T> {
  data: T;
  savedAt: number;
}

/** Older copies are not shown: prices and stock from weeks ago would mislead. */
export const COPY_MAX_AGE_MS = 7 * 86_400_000;

export function createCopies(store: CopyStore, scope: () => string, now = Date.now) {
  const memory = new Map<string, Copy<unknown>>();
  const full = (key: string) => `${scope()}|${key}`;
  return {
    /** The copy in memory, for the first drawing of a screen opened again. */
    peek: <T>(key: string): Copy<T> | null => (memory.get(full(key)) as Copy<T>) ?? null,
    async read<T>(key: string): Promise<Copy<T> | null> {
      const k = full(key);
      const known = memory.get(k);
      if (known) return known as Copy<T>;
      const row = await store.read(k).catch(() => null);
      if (!row || now() - row.savedAt > COPY_MAX_AGE_MS) return null;
      try {
        const copy = { data: JSON.parse(row.value) as T, savedAt: row.savedAt };
        memory.set(k, copy);
        return copy;
      } catch {
        return null;
      }
    },
    /** A phone that cannot save (full storage) still shows the fresh data. */
    async write<T>(key: string, data: T): Promise<Copy<T>> {
      const k = full(key);
      const copy = { data, savedAt: now() };
      memory.set(k, copy);
      await store
        .write(k, { value: JSON.stringify(data), savedAt: copy.savedAt })
        .catch(() => undefined);
      return copy;
    },
    async clear(): Promise<void> {
      memory.clear();
      await store.clear();
    },
  };
}
export type Copies = ReturnType<typeof createCopies>;
