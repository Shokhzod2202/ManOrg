import { ApiError, post, SIGNED_OUT } from './api';
import { itemKey } from './barcode';
import { transient } from './basket-sync';
import { storePath } from './guest';

/**
 * Decided 2026-12-12 (owner: "save the actual photo of the barcode … and what the scan read and
 * sent to the server … send it to the store's admin as a not registered product … don't ask the
 * user"): when the server says a scanned code is not in the store's list, the phone sends the
 * store's admins a report by itself. It carries what was read (and how), the forms the phone
 * looked it up under, what it sent, the server's answer and, for a camera read, a small photo of
 * the barcode cut to the scan frame (so it shows the code, not the shopper). The shopper sees
 * nothing more than the message they already get; a report that cannot be sent is dropped quietly.
 */

export type ScanSource = 'camera' | 'typed' | 'app';

/** How a code reached the Scan tab. */
export interface ScanMeta {
  source: ScanSource;
  /** The kind of barcode the reader said it was, when it said. */
  format: string | null;
  /** A small JPEG of the scan frame at the moment of the read (camera reads only). */
  photo?: () => Promise<Blob | null>;
}

export const TYPED: ScanMeta = { source: 'typed', format: null };

/** Longer side of the photo sent with a report, in pixels; with JPEG quality, about 20–60 KB. */
export const PHOTO_MAX_PX = 480;
export const PHOTO_QUALITY = 0.7;
/** The same code at the same store is reported once in this time from one phone. */
export const SAME_CODE_MS = 10 * 60_000;
/** Tries after the first, when there is no connection (the report is dropped after them). */
export const REPORT_RETRY_MS = [2000, 10_000, 30_000];

/** Only the server's own answer that the code is not in the store's products starts a report. */
export function unregisteredAnswer(e: unknown): e is ApiError {
  return (
    e instanceof ApiError &&
    e.status === 404 &&
    e.code === 'NOT_FOUND' &&
    /^Product\b/.test(e.message)
  );
}

/** What the phone did with the code, as the admin sees it under the report. */
export function reportDetails(code: string, sent: Record<string, string | number>, e: ApiError) {
  const forms = [...new Set([code, itemKey(code)])];
  return JSON.stringify({
    forms,
    sent,
    answer: { status: e.status, code: e.code, message: e.message.slice(0, 200) },
  });
}

/** The multipart body of a report. A JSON-safe format name only (letters, digits, - and _). */
export function reportForm(
  code: string,
  meta: ScanMeta,
  details: string,
  photo: Blob | null,
): FormData {
  const f = new FormData();
  f.set('code', code.trim().slice(0, 64));
  f.set('source', meta.source);
  const format = meta.format?.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32);
  if (format) f.set('format', format);
  f.set('details', details.slice(0, 4000));
  if (photo) f.set('photo', photo, 'barcode.jpg');
  return f;
}

const sentAt = new Map<string, number>();
/** Per store, from its scan catalog: whether its admins keep the reports on. */
const allowed = new Map<string, boolean>();

/**
 * Decided 2026-12-12 (owner): store admins turn the reports on and off. The phone sends one only
 * when the store's catalog said they are on, so with them off no photo leaves the phone.
 */
export function setReportsAllowed(storeId: string, on: boolean) {
  allowed.set(storeId, on);
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type ReportSend = (path: string, body: FormData) => Promise<unknown>;

/**
 * Sends one report in the background. Never throws and never shows anything: the shopper's
 * message stays as it was. Returns whether the report reached the server (for tests).
 */
export async function reportUnregistered(
  storeId: string,
  code: string,
  meta: ScanMeta,
  answer: ApiError,
  opts: {
    send?: ReportSend;
    delays?: number[];
    wait?: (ms: number) => Promise<void>;
    now?: () => number;
    /** A guest's report goes to the public route and is kept as a guest's (decided 2026-12-15). */
    guest?: boolean;
  } = {},
): Promise<boolean> {
  const { send = post, delays = REPORT_RETRY_MS, wait = sleep, now = Date.now } = opts;
  if (allowed.get(storeId) !== true) return false;
  const key = `${storeId}:${itemKey(code.trim())}`;
  const last = sentAt.get(key);
  if (last !== undefined && now() - last < SAME_CODE_MS) return false;
  sentAt.set(key, now());
  try {
    const photo = meta.photo ? await meta.photo().catch(() => null) : null;
    const body = reportForm(code, meta, reportDetails(code, { code }, answer), photo);
    const path = `${storePath(storeId, opts.guest === true)}/unregistered-scans`;
    for (let i = 0; ; i += 1) {
      try {
        await send(path, body);
        return true;
      } catch (e) {
        if (!transient(e) || i >= delays.length) return false;
        await wait(delays[i]!);
      }
    }
  } catch {
    return false;
  }
}

/** Forgets which codes were reported (tests, sign-out). */
export function forgetReports() {
  sentAt.clear();
}

if (typeof window !== 'undefined') {
  window.addEventListener(SIGNED_OUT, () => {
    forgetReports();
    allowed.clear();
  });
}
