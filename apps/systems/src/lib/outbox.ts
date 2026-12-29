import { createOutbox, type Job } from '@manorg/app-core';
import * as Crypto from 'expo-crypto';
import { useEffect, useSyncExternalStore } from 'react';
import { api, db, event, everyWhileInFront, messageOf, onAwake } from '@manorg/app-native';
import { dropPhoto, dropPhotos, photoPart } from './photo-file';

/**
 * Work done without a signal waits on the phone, also when the app closes, and goes out by itself
 * once each, in the organization it was done in. Only work that is safe later is here: a task's
 * photo and stock changes. Money, orders and shift times always need the server's answer at once.
 */
export interface TaskPhoto {
  kind: 'task-photo';
  taskId: string;
  /** The photo in the app's own folder. */
  file: string;
}
/** Stock in, Sold, Write off or Log Count. Its key makes sending it again count once. */
export interface StockMove {
  kind: 'stock';
  move: 'receive' | 'out' | 'count';
  body: unknown;
}
export type Work = (TaskPhoto | StockMove) & {
  org: string;
  /** What a person reads in "Waiting to send". */
  title: string;
};
export type WorkJob = Job<Work>;

const SCOPE = 'work';
const RETRY_MS = 5000;

async function send({ id, body }: WorkJob): Promise<unknown> {
  if (body.kind === 'stock')
    return api.post(`/market/stock/${body.move}`, body.body, { org: body.org, idempotencyKey: id });
  // The code that allows one photo is asked for when it goes out: it lasts five minutes.
  const { captureToken } = await api.post<{ captureToken: string }>(
    `/tasks/${body.taskId}/capture-token`,
    undefined,
    { org: body.org },
  );
  const form = new FormData();
  form.append('captureToken', captureToken);
  form.append('photo', await photoPart(body.file));
  return api.post(`/tasks/${body.taskId}/complete`, form, { org: body.org });
}

const box = createOutbox<Work, unknown>({
  store: db.jobs,
  newId: () => Crypto.randomUUID(),
  send,
});

/** Something waiting was answered: lists read again. */
export const workSent = event<Work>();
/** The server refused something that waited; said on screen with its reason. */
export const workRefused = event<{ work: Work; reason: string }>();

function finished(work: Work) {
  if (work.kind === 'task-photo') void dropPhoto(work.file);
}

/** Sends now, or keeps it until there is a signal. */
export async function submit(work: Work) {
  const r = await box.add(SCOPE, work);
  if (r.kind !== 'waiting') finished(work);
  if (r.kind === 'done') workSent.fire(work);
  return r;
}
export const loadOutbox = () => box.load();
export async function clearOutbox() {
  await box.clear();
  await dropPhotos();
}
export async function drop(job: WorkJob) {
  await box.drop(SCOPE, job.id);
  finished(job.body);
}
const read = () => box.list(SCOPE);
export const useWaiting = (): WorkJob[] => useSyncExternalStore(box.subscribe, read, read);

/** Mounted once, at the top of the app. */
export function useSendWaiting(signedIn: boolean) {
  const any = useWaiting().length > 0;
  useEffect(() => {
    if (!any || !signedIn) return;
    let busy = false;
    const run = () => {
      if (busy) return;
      busy = true;
      void box
        .flush(SCOPE, (job, outcome) => {
          finished(job.body);
          if (outcome.kind === 'refused')
            workRefused.fire({ work: job.body, reason: messageOf(outcome.error) });
          workSent.fire(job.body);
        })
        .finally(() => (busy = false));
    };
    run();
    const stop = everyWhileInFront(RETRY_MS, run);
    const off = onAwake(run);
    return () => {
      stop();
      off();
    };
  }, [any, signedIn]);
}
