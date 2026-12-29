import { itemKey } from '../shared';
import { api, ApiError, transient } from './api';
import { storePath } from './store-choice';

/**
 * When the server says a scanned code is not in the store's list, the app tells the store's admins
 * by itself, as the website does, if the store keeps those reports on. The app sends the code and
 * what was read, never a picture.
 */
export interface ScanMeta {
  source: 'camera' | 'typed' | 'app';
  /** The kind of barcode the camera said it was. */
  format: string | null;
}
export const TYPED: ScanMeta = { source: 'typed', format: null };

const SAME_CODE_MS = 10 * 60_000;
const RETRY_MS = [2000, 10_000, 30_000];
const sentAt = new Map<string, number>();
const allowed = new Map<string, boolean>();

/** From the store's catalog: whether its admins want these reports. */
export const setReportsAllowed = (storeId: string, on: boolean): void =>
  void allowed.set(storeId, on);

/** Only the server's own answer that the code is not in the store's products starts a report. */
export const unregisteredAnswer = (e: unknown): e is ApiError =>
  e instanceof ApiError &&
  e.status === 404 &&
  e.code === 'NOT_FOUND' &&
  /^Product\b/.test(e.message);

export async function reportUnregistered(
  storeId: string,
  code: string,
  meta: ScanMeta,
  answer: ApiError,
  guest = false,
): Promise<void> {
  if (allowed.get(storeId) !== true) return;
  const key = `${storeId}:${itemKey(code.trim())}`;
  if (Date.now() - (sentAt.get(key) ?? 0) < SAME_CODE_MS) return;
  sentAt.set(key, Date.now());
  const body = () => {
    const f = new FormData();
    f.append('code', code.trim().slice(0, 64));
    f.append('source', meta.source);
    const format = meta.format?.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32);
    if (format) f.append('format', format);
    f.append(
      'details',
      JSON.stringify({
        forms: [...new Set([code, itemKey(code)])],
        sent: { code },
        answer: {
          status: answer.status,
          code: answer.code,
          message: answer.message.slice(0, 200),
        },
      }).slice(0, 4000),
    );
    return f;
  };
  for (let i = 0; ; i += 1) {
    try {
      await api.post(`${storePath(storeId, guest)}/unregistered-scans`, body());
      return;
    } catch (e) {
      const wait = RETRY_MS[i];
      if (!transient(e) || wait === undefined) return;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}
