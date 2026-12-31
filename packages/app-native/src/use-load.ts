import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, copies } from './api';
import { t } from './i18n';
import { onAwake } from './awake';
import { app } from './setup';

export interface LoadState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** When the shown data is a saved copy because the server could not be reached. */
  savedAt: number | null;
  reload: () => Promise<void>;
  setData: (d: T) => void;
}

/** A saved copy belongs to the organization it was read in. */
const keyOf = (path: string): string => {
  const org = app().organization?.();
  return org ? `${org} ${path}` : path;
};

export const messageOf = (e: unknown): string =>
  e instanceof ApiError ? e.message : t('Something went wrong. Try again.');

/**
 * Reads one API path. The last copy shows at once and the fresh one replaces it; without a signal
 * the copy stays, marked with its time. A null path asks for nothing.
 */
export function useLoad<T>(path: string | null): LoadState<T> {
  return useRead<T>(path, api.get<T>);
}

/** The same for several paths read together, e.g. one list per supplier: all of them or none. */
export function useLoadAll<T>(paths: string[] | null): LoadState<T[]> {
  return useRead<T[]>(paths && ['', ...paths].join('|'), (key) =>
    Promise.all(
      key
        .split('|')
        .slice(1)
        .map((p) => api.get<T>(p)),
    ),
  );
}

function useRead<T>(path: string | null, read: (path: string) => Promise<T>): LoadState<T> {
  const how = useRef(read);
  how.current = read;
  const first = path ? copies.peek<T>(keyOf(path)) : null;
  const [data, setState] = useState<T | null>(first?.data ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const shown = useRef(path);
  if (shown.current !== path) {
    shown.current = path;
    setState(first?.data ?? null);
    setError(null);
    setSavedAt(null);
    setLoading(path !== null);
  }

  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      const fresh = await how.current(path);
      void copies.write(keyOf(path), fresh);
      if (shown.current !== path) return;
      setState(fresh);
      setError(null);
      setSavedAt(null);
    } catch (e) {
      // Only a missing connection falls back to the copy; a refusal is always said.
      const copy =
        e instanceof ApiError && e.status === 0 ? await copies.read<T>(keyOf(path)) : null;
      if (shown.current !== path) return;
      if (copy) {
        setState((d) => d ?? copy.data);
        setSavedAt(copy.savedAt);
        setError(null);
      } else setError(messageOf(e));
    } finally {
      if (shown.current === path) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    if (!path) return;
    let live = true;
    void copies.read<T>(keyOf(path)).then((c) => {
      if (live && c) setState((d) => d ?? c.data);
    });
    void reload();
    const off = onAwake(() => void reload());
    return () => {
      live = false;
      off();
    };
  }, [path, reload]);

  const setData = useCallback(
    (d: T) => {
      setState(d);
      setSavedAt(null);
      if (path) void copies.write(keyOf(path), d);
    },
    [path],
  );
  return { data, error, loading, savedAt, reload, setData };
}

/** Runs a change and keeps its error to show beside the form. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const run = useCallback(async <R>(fn: () => Promise<R>): Promise<R | undefined> => {
    setBusy(true);
    setError(null);
    setFields({});
    try {
      return await fn();
    } catch (e) {
      setError(messageOf(e));
      if (e instanceof ApiError) setFields(e.fields);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, fields, run, setError };
}
