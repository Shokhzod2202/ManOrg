import { TooOld } from '@manorg/app-core';
import { ApiError, transient } from './api';
import { t } from './i18n';

/** Why an item was not added, each reason in its own words (the website's). */
export function scanProblem(e: unknown, known?: { name: string } | null, code?: string): string {
  if (e instanceof TooOld)
    return t('{name} waited too long for a connection. Scan it again.', {
      name: known?.name ?? code ?? t('Item'),
    });
  if (e instanceof ApiError) {
    if (e.status === 404 && e.code === 'NOT_FOUND' && /^Product\b/.test(e.message)) {
      if (known)
        return t('{name} is no longer sold in the app here. Pay for it at the counter.', {
          name: known.name,
        });
      return code
        ? t('Barcode {code} is not in this store’s list. Pay for this item at the counter.', {
            code,
          })
        : t('This item is not in this store’s list. Pay for it at the counter.');
    }
    if (e.code === 'SCAN_IN_STORE')
      return t('This store lets you scan only inside it. Go in, then tap Check again on Scan.');
    if (e.code === 'NO_PRICE')
      return known
        ? t('{name} has no price in the app yet. Pay for it at the counter.', { name: known.name })
        : t('This item has no price in the app yet. Pay for it at the counter.');
    if (e.status === 0) return t('No connection, so the item was not checked.');
    if (!transient(e)) return e.message;
  }
  return t('The item could not be checked just now.');
}
