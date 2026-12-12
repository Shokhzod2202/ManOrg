import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { ApiError, post, SIGNED_OUT } from './api';
import type { Basket } from './types';
import type { ScanMeta } from './unregistered-report';

/**
 * Decided 2026-12-12 (owner: "Try again" after a failed scan is not good enough): a scan the
 * server could not answer is sent again quietly, and if the connection is still gone it waits on
 * the phone as "Checking" and is added by itself once the connection is back. Every scan carries
 * a key, so sending it again never adds it twice. While anything is waiting, Pay stays closed, so
 * the shopper never pays a total that leaves out something in their hands.
 */

export type AddBody = { code: string } | { productId: string; quantity: number };

export interface PendingScan {
  key: string;
  body: AddBody;
  /** From the phone's copy of the store's barcodes, when it knows the item. */
  name: string | null;
  price: number | null;
  /** How the code was read, for a report to the store if it is not in its list. */
  meta?: ScanMeta;
}

export type AddOutcome =
  { kind: 'added'; basket: Basket } | { kind: 'waiting' } | { kind: 'refused'; error: unknown };

/** No answer that says anything about the item: no connection, a busy or restarting server. */
export function transient(e: unknown): boolean {
  if (!(e instanceof ApiError)) return true;
  if (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500) return true;
  // A 404 that is not the API's own answer (a page shown while the server restarts).
  return e.status === 404 && e.code !== 'NOT_FOUND';
}

/** The quiet tries after the first one, before a scan waits as Checking. */
export const RETRY_DELAYS_MS = [500, 1500];
/** How often waiting scans are sent again (also when the connection returns). */
export const WAITING_RETRY_MS = 4000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function withRetries<T>(
  send: () => Promise<T>,
  delays: number[] = RETRY_DELAYS_MS,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<T> {
  try {
    return await send();
  } catch (e) {
    if (!transient(e) || delays.length === 0) throw e;
  }
  await wait(delays[0]!);
  return withRetries(send, delays.slice(1), wait);
}

export type Send = (body: AddBody, key: string) => Promise<{ basket: Basket }>;

export function sendTo(storeId: string): Send {
  const path = `/client/stores/${storeId}/basket/lines`;
  return (body, key) => post<{ basket: Basket }>(path, body, { idempotencyKey: key });
}

export function newScanKey(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `scan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// ---- Scans waiting as Checking, per store (in memory; gone on reload or sign-out) -----------

const waiting = new Map<string, PendingScan[]>();
const listeners = new Set<() => void>();
const NONE: PendingScan[] = [];
function emit() {
  for (const l of listeners) l();
}

export function waitingScans(storeId: string): PendingScan[] {
  return waiting.get(storeId) ?? NONE;
}

export function keepWaiting(storeId: string, scan: PendingScan) {
  waiting.set(storeId, [...waitingScans(storeId), scan]);
  emit();
}

export function dropWaiting(storeId: string, key?: string) {
  const left = key ? waitingScans(storeId).filter((s) => s.key !== key) : [];
  if (left.length) waiting.set(storeId, left);
  else waiting.delete(storeId);
  emit();
}

if (typeof window !== 'undefined') {
  window.addEventListener(SIGNED_OUT, () => {
    waiting.clear();
    emit();
  });
}

const noneOnServer = () => NONE;

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

// ---- One basket change at a time, per store ----------------------------------------------

const queues = new Map<string, Promise<unknown>>();

/**
 * With continuous scanning, reads come quicker than answers, so basket changes go to the server
 * one at a time, in the order they were made (decided 2026-12-12).
 */
export function inBasketQueue<T>(storeId: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(storeId) ?? Promise.resolve()).then(job, job);
  const settled = next.catch(() => undefined);
  queues.set(storeId, settled);
  return next;
}

/** Adds one scan or tap; it waits as Checking when the server cannot be reached. */
export function addScan(
  storeId: string,
  body: AddBody,
  known: { name: string; price: number | null } | null,
  send: Send = sendTo(storeId),
  delays: number[] = RETRY_DELAYS_MS,
  meta?: ScanMeta,
): Promise<AddOutcome> {
  const scan: PendingScan = {
    key: newScanKey(),
    body,
    name: known?.name ?? null,
    price: known?.price ?? null,
    meta,
  };
  return inBasketQueue(storeId, async (): Promise<AddOutcome> => {
    // Behind scans that are still waiting, so the basket keeps the order they were made in.
    if (waitingScans(storeId).length) {
      keepWaiting(storeId, scan);
      return { kind: 'waiting' };
    }
    try {
      const res = await withRetries(() => send(body, scan.key), delays);
      return { kind: 'added', basket: res.basket };
    } catch (e) {
      if (!transient(e)) return { kind: 'refused', error: e };
      keepWaiting(storeId, scan);
      return { kind: 'waiting' };
    }
  });
}

/**
 * Sends the waiting scans again, oldest first, and stops at the first that still gets no answer.
 * Each one that the server answers leaves the list, added or refused.
 */
export function sendWaiting(
  storeId: string,
  onAnswer: (scan: PendingScan, outcome: AddOutcome) => void,
  send: Send = sendTo(storeId),
  delays: number[] = RETRY_DELAYS_MS,
): Promise<void> {
  return inBasketQueue(storeId, async () => {
    for (const scan of waitingScans(storeId)) {
      // Taken off the list (minus, Cancel all) while earlier ones were being sent.
      if (!waitingScans(storeId).some((s) => s.key === scan.key)) continue;
      let outcome: AddOutcome;
      try {
        const res = await withRetries(() => send(scan.body, scan.key), delays);
        outcome = { kind: 'added', basket: res.basket };
      } catch (e) {
        if (transient(e)) return;
        outcome = { kind: 'refused', error: e };
      }
      dropWaiting(storeId, scan.key);
      onAnswer(scan, outcome);
    }
  });
}

/**
 * The store's waiting scans, sent again every few seconds, when the connection returns and when
 * the app comes back to the front, for as long as any is waiting.
 */
export function useWaitingScans(
  storeId: string,
  onAnswer: (scan: PendingScan, outcome: AddOutcome) => void,
): PendingScan[] {
  const read = useCallback(() => waitingScans(storeId), [storeId]);
  const list = useSyncExternalStore(subscribe, read, noneOnServer);
  const answer = useRef(onAnswer);
  answer.current = onAnswer;
  const any = list.length > 0;
  useEffect(() => {
    if (!any) return;
    let sending = false;
    const done = () => {
      sending = false;
    };
    const run = () => {
      if (sending || document.visibilityState === 'hidden') return;
      sending = true;
      const reply = (s: PendingScan, o: AddOutcome) => answer.current(s, o);
      void sendWaiting(storeId, reply).then(done, done);
    };
    const timer = setInterval(run, WAITING_RETRY_MS);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [storeId, any]);
  return list;
}
