/**
 * Decided 2026-12-29: counts the stores that added a public Manual supplier before the count was
 * kept, for the order of Find suppliers.
 *   pnpm --filter @manorg/api supplier-stores:backfill -- --dry-run
 *   pnpm --filter @manorg/api supplier-stores:backfill
 *
 * It only raises that one number (`custom_suppliers.added_count`); running it again changes
 * nothing. Until it runs, those suppliers show fewer stores than they have. The log is counts only.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { backfillSupplierStores } from '../src/market/supplier-stores-backfill';

loadEnv({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const { copied, raised } = await backfillSupplierStores({ dryRun });
  console.log(`${dryRun ? 'Dry run.' : 'Done.'} copied=${copied} raised=${raised}`);
}

main().catch(() => {
  console.error('Supplier stores backfill failed.');
  process.exit(1);
});
