import type { CopyRow, Job } from '@manorg/app-core';
import type { LocalDb } from './db-types';
import { app } from './setup';

/** Only for looking at the screens in a computer's browser while building: nothing is encrypted. */
const name = (k: string) => `${app().id}.${k}`;
const copies = new Map<string, CopyRow>();
let jobs: Job[] = [];
export const db: LocalDb = {
  copies: {
    read: async (k) => copies.get(k) ?? null,
    write: async (k, r) => void copies.set(k, r),
    clear: async () => copies.clear(),
  },
  jobs: {
    all: async () => jobs,
    add: async (j) => void (jobs = [...jobs, j]),
    remove: async (id) => void (jobs = jobs.filter((j) => j.id !== id)),
    clear: async () => void (jobs = []),
  },
  get: (k) => localStorage.getItem(name(k)),
  set: (k, v) => (v === null ? localStorage.removeItem(name(k)) : localStorage.setItem(name(k), v)),
};
