import type { CopyStore, JobStore } from '@manorg/app-core';

export interface LocalDb {
  copies: CopyStore;
  jobs: JobStore;
  get(key: string): string | null;
  set(key: string, value: string | null): void;
}
