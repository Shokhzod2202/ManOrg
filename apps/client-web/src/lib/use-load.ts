'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, session, shownData as shown } from './api';
import { t } from './i18n';

/**
 * Decided 2026-12-07 (owner: "very slow with noticeable lag on a mid-range Android phone"): a
 * screen opened again shows what it showed last time straight away and refreshes it in the
 * background, instead of "Loading…" on every tab. The copy lives in memory only (gone on reload,
 * sign-in and sign-out) and is kept per organization.
 *
 * A screen is known by its load code and its dependencies, so the same list with other inputs
 * (another supplier, another date) never shows the wrong copy.
 */
const MAX_SHOWN = 80;

function keyFor(load: () => unknown, deps: unknown[]): string | null {
  try {
    return `${session.org() ?? ''}|${load.toString()}|${JSON.stringify(deps)}`;
  } catch {
    return null; // dependencies that cannot be written down: no copy
  }
}

function remember(key: string, data: unknown): void {
  shown.delete(key);
  shown.set(key, data);
  if (shown.size > MAX_SHOWN) shown.delete(shown.keys().next().value as string);
}

/** Loads data for a screen, with loading and error states and a reload for after changes. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const key = keyFor(load, deps);
  const [data, setState] = useState<T | null>(() =>
    key && shown.has(key) ? (shown.get(key) as T) : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const fresh = await run();
      if (key) remember(key, fresh);
      setState(fresh);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
    } finally {
      setLoading(false);
    }
    // `key` follows `run`'s dependencies and the organization.
  }, [run]);
  useEffect(() => {
    void reload();
  }, [reload]);
  // New inputs: their last copy shows while they load; without one, the current data stays
  // (a search keeps its old results while the new ones come).
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    if (key && shown.has(key)) setState(shown.get(key) as T);
  }
  const setData = useCallback(
    (next: T | null | ((prev: T | null) => T | null)) => {
      setState((prev) => {
        const value = typeof next === 'function' ? (next as (p: T | null) => T | null)(prev) : next;
        if (key) {
          if (value === null) shown.delete(key);
          else remember(key, value);
        }
        return value;
      });
    },
    [key],
  );
  return { data, error, loading, reload, setData };
}

/**
 * The value once it has stopped changing for `ms`: a search box asks the server after a short
 * pause in typing, not on every letter.
 */
export function useDebounced<T>(value: T, ms = 250): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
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
      if (e instanceof ApiError) {
        setError(e.message);
        setFields(e.fields);
      } else setError(t('Something went wrong. Try again.'));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, fields, run, setError };
}
