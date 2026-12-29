import { createOutbox, type Job, type Outcome } from '@manorg/app-core';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Basket } from '../shared';
import { api } from './api';
import { everyWhileInFront, onAwake } from './awake';
import { db } from './db';
import type { ScanMeta } from './report';

/**
 * Adding to the basket. A scan the server cannot answer waits on the phone as "Checking", also
 * when the app closes, and is added by itself once the connection is back. Each one has a key, so
 * sending it again never adds it twice. While any waits, Pay stays closed, so nobody pays a total
 * that leaves out something in their hands.
 */
export type AddBody = { code: string } | { productId: string; quantity: number };
export interface Scan {
  body: AddBody;
  /** As the phone's own copy of the store's list has it. */
  name: string | null;
  price: number | null;
  meta?: ScanMeta;
}
export type ScanJob = Job<Scan>;
export type AddOutcome = Outcome<Basket>;

/** A basket left waiting longer than this is not added: the shopper is long gone. */
const MAX_AGE_MS = 12 * 3_600_000;
const RETRY_MS = 4000;

export const scans = createOutbox<Scan, Basket>({
  store: db.jobs,
  newId: () => Crypto.randomUUID(),
  maxAgeMs: MAX_AGE_MS,
  send: async (job) =>
    (
      await api.post<{ basket: Basket }>(
        `/client/stores/${job.scope}/basket/lines`,
        job.body.body,
        { idempotencyKey: job.id },
      )
    ).basket,
});

/** The store's waiting scans, sent again every few seconds and when the connection returns. */
export function useWaitingScans(
  storeId: string,
  onAnswer: (scan: Scan, outcome: AddOutcome) => void,
): ScanJob[] {
  const read = () => scans.list(storeId);
  const list = useSyncExternalStore(scans.subscribe, read, read);
  const answer = useRef(onAnswer);
  answer.current = onAnswer;
  const any = list.length > 0;
  useEffect(() => {
    if (!any) return;
    let sending = false;
    const run = () => {
      if (sending) return;
      sending = true;
      void scans
        .flush(storeId, (job, outcome) => answer.current(job.body, outcome))
        .finally(() => {
          sending = false;
        });
    };
    run();
    const stop = everyWhileInFront(RETRY_MS, run);
    const off = onAwake(run);
    return () => {
      stop();
      off();
    };
  }, [storeId, any]);
  return list;
}
