import { transient } from './api';

/**
 * Work done without a signal (decided 2026-12-29, native apps plan): it waits on the phone, also
 * when the app closes, and goes out by itself, once each. Every job has a key the server
 * remembers, so sending it again never counts twice.
 */
export interface Job<B = unknown> {
  /** The Idempotency-Key. */
  id: string;
  /** What it belongs to, e.g. a store's basket. Jobs of one scope keep their order. */
  scope: string;
  body: B;
  createdAt: number;
}

export interface JobStore {
  all(): Promise<Job[]>;
  add(job: Job): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
}

export type Outcome<R> =
  { kind: 'done'; result: R } | { kind: 'waiting' } | { kind: 'refused'; error: unknown };

/** The quiet tries after the first one, before a job waits. */
export const RETRY_WAITS_MS = [500, 1500];

export interface OutboxOptions<B, R> {
  store: JobStore;
  send: (job: Job<B>) => Promise<R>;
  newId: () => string;
  /** Jobs older than this are dropped (`refused`), e.g. a basket from yesterday. */
  maxAgeMs?: number;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}

export class TooOld extends Error {}

export function createOutbox<B, R>(o: OutboxOptions<B, R>) {
  const now = o.now ?? Date.now;
  const wait = o.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let jobs: Job<B>[] = [];
  const views = new Map<string, Job<B>[]>();
  const listeners = new Set<() => void>();
  const queues = new Map<string, Promise<unknown>>();

  function changed(next: Job<B>[]) {
    jobs = next;
    views.clear();
    for (const l of listeners) l();
  }

  /** The waiting jobs of a scope; the same list object until something changes. */
  function list(scope: string): Job<B>[] {
    let v = views.get(scope);
    if (!v) {
      v = jobs.filter((j) => j.scope === scope);
      views.set(scope, v);
    }
    return v;
  }

  /** One change at a time per scope, in the order they were made. */
  function inOrder<T>(scope: string, job: () => Promise<T>): Promise<T> {
    const next = (queues.get(scope) ?? Promise.resolve()).then(job, job);
    queues.set(
      scope,
      next.catch(() => undefined),
    );
    return next;
  }

  async function sendWithTries(job: Job<B>): Promise<R> {
    for (let i = 0; ; i += 1) {
      try {
        return await o.send(job);
      } catch (e) {
        const ms = RETRY_WAITS_MS[i];
        if (!transient(e) || ms === undefined) throw e;
        await wait(ms);
      }
    }
  }

  async function keep(job: Job<B>): Promise<Outcome<R>> {
    changed([...jobs, job]);
    await o.store.add(job).catch(() => undefined);
    return { kind: 'waiting' };
  }

  async function remove(id: string): Promise<void> {
    changed(jobs.filter((j) => j.id !== id));
    await o.store.remove(id).catch(() => undefined);
  }

  return {
    list,
    inOrder,
    subscribe(l: () => void): () => void {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    /** Reads what waited when the app was closed. */
    async load(): Promise<void> {
      const saved = (await o.store.all().catch(() => [])) as Job<B>[];
      const known = new Set(jobs.map((j) => j.id));
      if (saved.length) changed([...saved.filter((j) => !known.has(j.id)), ...jobs]);
    },
    /** Sends a job now; without a signal it waits. */
    add(scope: string, body: B): Promise<Outcome<R>> {
      const job: Job<B> = { id: o.newId(), scope, body, createdAt: now() };
      // Others already wait: this one goes behind them at once, without waiting for their tries.
      if (list(scope).length) return keep(job);
      return inOrder(scope, async (): Promise<Outcome<R>> => {
        // Behind jobs that still wait, so the order stays as it was made.
        if (list(scope).length) return keep(job);
        try {
          return { kind: 'done', result: await sendWithTries(job) };
        } catch (error) {
          return transient(error) ? keep(job) : { kind: 'refused', error };
        }
      });
    },
    /** Sends the waiting jobs, oldest first; stops at the first that still gets no answer. */
    flush(scope: string, onAnswer: (job: Job<B>, outcome: Outcome<R>) => void): Promise<void> {
      return inOrder(scope, async () => {
        for (const job of list(scope)) {
          // Taken off the list by the person while earlier ones were being sent.
          if (!list(scope).some((j) => j.id === job.id)) continue;
          let outcome: Outcome<R>;
          if (o.maxAgeMs !== undefined && now() - job.createdAt > o.maxAgeMs) {
            outcome = { kind: 'refused', error: new TooOld('Too old to send') };
          } else {
            try {
              outcome = { kind: 'done', result: await sendWithTries(job) };
            } catch (error) {
              if (transient(error)) return;
              outcome = { kind: 'refused', error };
            }
          }
          await remove(job.id);
          onAnswer(job, outcome);
        }
      });
    },
    async drop(scope: string, id?: string): Promise<void> {
      for (const j of list(scope)) if (!id || j.id === id) await remove(j.id);
    },
    async clear(): Promise<void> {
      changed([]);
      await o.store.clear();
    },
  };
}
export type Outbox<B, R> = ReturnType<typeof createOutbox<B, R>>;
