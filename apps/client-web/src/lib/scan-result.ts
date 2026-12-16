import { ApiError } from './api';
import { transient } from './basket-sync';
import { t } from './i18n';

/**
 * Decided 2026-12-12 (owner: say exactly why an item cannot be bought in the app): each reason
 * has its own words. Only the server's own answer says an item is not in the store's list or has
 * no price; a dropped connection or a busy server never does (that scan waits as Checking).
 * `known` is the item as the phone's copy of the store's barcodes has it, `code` what was read.
 */
export function scanProblem(e: unknown, known?: { name: string } | null, code?: string): string {
  if (e instanceof ApiError) {
    if (e.status === 404 && e.code === 'NOT_FOUND' && /^Product\b/.test(e.message)) {
      if (known) {
        return t('{name} is no longer sold in the app here. Pay for it at the counter.', {
          name: known.name,
        });
      }
      return code
        ? t('Barcode {code} is not in this store’s list. Pay for this item at the counter.', {
            code,
          })
        : t('This item is not in this store’s list. Pay for it at the counter.');
    }
    // Decided 2026-12-16 (owner): the store lets clients scan only inside it.
    if (e.code === 'SCAN_IN_STORE')
      return t('This store lets you scan only inside it. Go in, then tap Check again on Scan.');
    if (e.code === 'NO_PRICE') {
      return known
        ? t('{name} has no price in the app yet. Pay for it at the counter.', { name: known.name })
        : t('This item has no price in the app yet. Pay for it at the counter.');
    }
    if (e.status === 0) return t('No connection, so the item was not checked.');
    // Other refusals with a reason (a weighed pack with +) say it as the server wrote it.
    if (!transient(e)) return e.message;
  }
  return t('The item could not be checked just now.');
}
