'use client';
import { useEffect, useRef, useState } from 'react';
import { get, post } from './api';
import { useSession } from './session';

/**
 * Decided 2026-12-10 (owner): smart defaults. The app learns each person's choices per
 * organization (which report they open, how long an order should last…) and opens on the one
 * they pick most, once they picked it at least twice. Every learned default shows on screen and
 * changes with one tap; Settings → Smart defaults lists what was learned and turns it off.
 * Decided 2026-12-10 (owner, SDD-1 to SDD-7): deleting is hard to reach and undoable for 30 days.
 */
export type HabitKey =
  | 'reports.view'
  | 'reports.range'
  | 'reports.order'
  | 'stock.cover'
  | 'stock.history'
  | 'trends.days'
  | 'trends.order'
  | 'pick.copy'
  | 'shifts.span'
  | 'supplier.paidBy'
  | 'taxInvoices.period';

export interface Habit {
  key: HabitKey;
  value: string | null;
  lastValue: string;
  counts: Record<string, number>;
  uses: number;
  updatedAt: string;
}

let cache: { org: string; load: Promise<Map<string, Habit>> } | null = null;

function habitsFor(org: string): Promise<Map<string, Habit>> {
  if (cache?.org !== org) {
    const load = get<{ items: Habit[] }>('/me/habits')
      .then((r) => new Map(r.items.map((h) => [h.key, h])))
      .catch(() => new Map<string, Habit>());
    cache = { org, load };
  }
  return cache.load;
}

/** Forgets the copy in this tab (after Clear). */
export function forgetHabits() {
  cache = null;
}

/** A learned choice waiting in Recently deleted (SDD-5), with the day it goes for good. */
export interface DeletedHabit {
  key: HabitKey;
  counts: Record<string, number>;
  uses: number;
  deletedAt: string;
  removeAfter: string;
}

/** Whether smart defaults are on for this person (on unless they turned them off). */
export function useSmartDefaults(): boolean {
  const { me } = useSession();
  return me?.preferences?.smartDefaults !== false;
}

/**
 * A choice that starts on what this person usually picks. Returns the value, a setter that also
 * records the pick, and whether the value shown is a learned one (to say so on screen).
 */
export function useHabit<T extends string>(
  key: HabitKey,
  fallback: T,
  allowed: readonly T[],
): [T, (v: T, record?: boolean) => void, boolean] {
  const { org } = useSession();
  const on = useSmartDefaults();
  const orgId = org?.organization.id ?? null;
  const [value, setValue] = useState<T>(fallback);
  const [learnedShown, setLearnedShown] = useState(false);
  const touched = useRef(false);

  useEffect(() => {
    if (!on || !orgId) return;
    let live = true;
    void habitsFor(orgId).then((m) => {
      const v = m.get(key)?.value;
      if (!live || touched.current || !v || !(allowed as readonly string[]).includes(v)) return;
      setValue(v as T);
      setLearnedShown(v !== fallback);
    });
    return () => {
      live = false;
    };
    // `allowed` and `fallback` are constants at each call site.
  }, [on, orgId, key]);

  /** `record` false: the screen changed it on its own, so it is not learned as a pick. */
  const pick = (v: T, record = true) => {
    touched.current = true;
    setValue(v);
    setLearnedShown(false);
    if (!record || !on || !orgId) return;
    void post<{ value: string | null }>('/me/habits', { key, value: v })
      .then(() => forgetHabits())
      .catch(() => undefined);
  };
  return [value, pick, learnedShown];
}
