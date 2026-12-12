import { ApiError } from './api';
import { t } from './i18n';

/**
 * Decided 2026-12-12 (owner: a product in the system was sometimes "not sold in the app"): only
 * the server's own answer that no product has this barcode here says "not sold". A dropped
 * connection, a busy or restarting server, or any other 404 (no JSON answer, the store link gone)
 * says the item could not be checked and offers Try again, because the item may well be sold.
 */
export type ScanProblem = { text: string; retry: boolean };

export function scanProblem(e: unknown): ScanProblem {
  if (e instanceof ApiError) {
    if (e.status === 404 && e.code === 'NOT_FOUND' && /^Product\b/.test(e.message))
      return {
        text: t('This item is not sold in the app here. Pay for it at the counter.'),
        retry: false,
      };
    if (e.status === 0)
      return { text: t('No connection, so the item was not checked.'), retry: true };
    // Refusals with a reason (no price, a weighed pack with +) say it as the server wrote it.
    if (
      e.status >= 400 &&
      e.status < 500 &&
      e.status !== 404 &&
      e.status !== 408 &&
      e.status !== 429
    )
      return { text: e.message, retry: false };
  }
  return { text: t('The item could not be checked just now.'), retry: true };
}
