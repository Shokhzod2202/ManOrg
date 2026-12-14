/**
 * Decided 2026-12-14: small copies of product pictures stored before the catalog used them.
 *   pnpm --filter @manorg/api product-thumbs:backfill
 *   pnpm --filter @manorg/api product-thumbs:backfill -- --dry-run
 *
 * Safe on the live database: it only reads product picture keys and writes new files next to the
 * originals (`<id>.thumb.<uuid>.webp`). It changes no row and does not overwrite a file, so
 * running it again does nothing new. A picture that cannot be read is counted and skipped.
 * The log is counts only. Needs the same storage settings as the API.
 *
 * The API can do the same after it starts, without waiting on it, when PRODUCT_THUMB_BACKFILL=true.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import {
  backfillProductThumbs,
  loadProductImageKeys,
  thumbCountLine,
} from '../src/storage/product-thumb-backfill';
import { StorageService } from '../src/storage/storage.service';

loadEnv({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const storage = new StorageService();
  const keys = await loadProductImageKeys();
  const counts = await backfillProductThumbs(storage, keys, { dryRun });
  console.log(thumbCountLine(counts, dryRun));
}

main().catch(() => {
  console.error('Product thumbnail backfill failed.');
  process.exit(1);
});
