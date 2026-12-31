/**
 * Decided 2026-12-30 (owner, issue 209): takes products that are only on Manual suppliers' lists out
 * of a store's products. It is run by hand, never by a deployment, and only looks unless told:
 *   pnpm --filter @manorg/api supplier-only:detach -- --store=<id>            the report, nothing written
 *   pnpm --filter @manorg/api supplier-only:detach -- --store=<id> --apply    after the owner's OK
 *
 *   --created-from=2026-12-29T00:00:00+09:00   only products made from this time
 *   --created-before=2026-12-31T00:00:00+09:00 and before that one
 *   --without-pos-report                       apply though the POS sync has not reported yet
 *
 * The report names products and suppliers, so keep it private.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { detachSupplierOnlyProducts, type SeenProduct } from '../src/market/supplier-only-cleanup';

loadEnv({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

const FLAGS = ['--apply', '--without-pos-report'];
const VALUES = ['--store', '--created-from', '--created-before'];
const args = process.argv.slice(2).filter((a) => a !== '--');
const value = (name: string) =>
  args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1) || undefined;

function time(name: string): string | undefined {
  const v = value(name);
  if (v && Number.isNaN(Date.parse(v))) throw new Error(`${name} is not a time: ${v}`);
  return v;
}

const line = (p: SeenProduct) =>
  `  ${p.name} [${p.barcodes.join(', ') || 'no barcode'}] on: ${p.suppliers.join(', ')}`;

async function main() {
  // A mistyped flag must not turn into another run than the one meant.
  const wrong = args.filter((a) => !FLAGS.includes(a) && !VALUES.includes(a.split('=')[0]!));
  if (wrong.length) throw new Error(`Unknown option: ${wrong.join(' ')}`);
  const storeId = value('--store');
  if (!storeId) throw new Error('Say which store: --store=<organization id>');
  const r = await detachSupplierOnlyProducts({
    storeId,
    apply: args.includes('--apply'),
    createdFrom: time('--created-from'),
    createdBefore: time('--created-before'),
    withoutPosReport: args.includes('--without-pos-report'),
  });
  console.log(`${r.applied ? 'Applied.' : 'Dry run, nothing written.'} Store: ${r.store}`);
  console.log(`POS: ${r.posName ?? 'not set'}, products it reported: ${r.posProducts}`);
  console.log(`\nOnly on suppliers' lists (${r.detach.length}):`);
  for (const p of r.detach) console.log(line(p));
  console.log(`\nLeft alone (${r.skipped.length}):`);
  for (const p of r.skipped) console.log(`${line(p)} because: ${p.why.join(', ')}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'The clean-up failed. Nothing was changed.');
  process.exit(1);
});
