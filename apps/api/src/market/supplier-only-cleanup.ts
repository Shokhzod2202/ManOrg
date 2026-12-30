import { Client } from 'pg';

/** A product the clean-up looked at. */
export interface SeenProduct {
  id: string;
  name: string;
  barcodes: string[];
  suppliers: string[];
}
export interface CleanupReport {
  store: string;
  posName: string | null;
  /** How many products the POS sync said it has; the clean-up trusts only that. */
  posProducts: number;
  /** Only on suppliers' lists: taken out of the store's products (or would be, on a dry run). */
  detach: SeenProduct[];
  /** On a supplier's list too, but left alone, and why. */
  skipped: (SeenProduct & { why: string[] })[];
  applied: boolean;
}
export interface CleanupOptions {
  storeId: string;
  /** Without it nothing is written: the report only. */
  apply?: boolean;
  /** Only products made from this time, and before that one (ISO). */
  createdFrom?: string;
  createdBefore?: string;
  /** Write although the POS sync has not reported its products yet. */
  withoutPosReport?: boolean;
}

/** These may point at a supplier-only product: its place on the lists, and its barcodes. */
const ALLOWED = ['custom_supplier_items', 'custom_supplier_order_lines', 'product_barcodes'];
/** Lists kept as JSON that name products by id. */
const JSON_LISTS = ['stock_counts', 'standing_orders', 'order_drafts', 'telegram_order_drafts'];
/** The clean-up is run by the operator, not by a member. */
const SYSTEM = '00000000-0000-4000-8000-000000000000';

/**
 * Decided 2026-12-30 (owner, issue 209): takes the products that exist only because of a Manual
 * supplier's list out of the store's products. Each supplier's item first gets what it showed (name,
 * barcodes, code, picture), so the lists and orders stay as they are; then the link is cut and the
 * product is hidden like a deleted one (deleted_at, with supplier_only_at). No row is deleted.
 *
 * A product stays when anything else in the database points at it: a price, stock, a sale, a count,
 * a star, a promotion, and any table added later. So does one the POS has.
 *
 * Row-level security stays on; it works in one store, in one transaction. Running it again finds
 * nothing.
 */
export async function detachSupplierOnlyProducts(opts: CleanupOptions): Promise<CleanupReport> {
  const url = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_MIGRATION_URL or DATABASE_URL.');
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query(opts.apply ? 'BEGIN' : 'BEGIN TRANSACTION READ ONLY');
    await db.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.organization_id', $2, true)`,
      ['00000000-0000-0000-0000-000000000000', opts.storeId],
    );
    const store = (
      await db.query<{ name: string; type: string; pos_name: string | null }>(
        'SELECT name, type::text, pos_name FROM organizations WHERE id = $1',
        [opts.storeId],
      )
    ).rows[0];
    if (!store) throw new Error('No organization has this id.');
    if (store.type !== 'contractor') throw new Error('This organization is not a store.');
    const posProducts = Number(
      (
        await db.query<{ n: string }>(
          `SELECT count(*) AS n FROM products
           WHERE organization_id = $1 AND pos_registered_at IS NOT NULL`,
          [opts.storeId],
        )
      ).rows[0]!.n,
    );

    // Locked while it works: a sale or a delivery of one of them waits, then finds it hidden.
    const found = (
      await db.query<{ id: string; name: string; pos: boolean }>(
        `SELECT p.id, p.name, p.pos_registered_at IS NOT NULL AS pos FROM products p
         WHERE p.organization_id = $1 AND p.deleted_at IS NULL
           AND ($2::timestamptz IS NULL OR p.created_at >= $2)
           AND ($3::timestamptz IS NULL OR p.created_at < $3)
           AND EXISTS (SELECT 1 FROM custom_supplier_items i
                       WHERE i.organization_id = $1 AND i.product_id = p.id)
         ORDER BY p.name, p.id ${opts.apply ? 'FOR UPDATE OF p' : ''}`,
        [opts.storeId, opts.createdFrom ?? null, opts.createdBefore ?? null],
      )
    ).rows;
    const ids = found.map((p) => p.id);
    const why = new Map<string, string[]>();
    const keep = (id: string, reason: string) => why.set(id, [...(why.get(id) ?? []), reason]);
    for (const p of found) if (p.pos) keep(p.id, 'in the POS');

    // Every table with a product column, so a table added later protects its products too.
    const tables = await db.query<{ table_name: string }>(
      `SELECT c.table_name FROM information_schema.columns c
       JOIN information_schema.tables t USING (table_schema, table_name)
       WHERE c.table_schema = current_schema() AND c.column_name = 'product_id'
         AND t.table_type = 'BASE TABLE' ORDER BY c.table_name`,
    );
    for (const { table_name } of tables.rows) {
      if (ALLOWED.includes(table_name)) continue;
      const used = await db.query<{ id: string }>(
        `SELECT DISTINCT product_id AS id FROM "${table_name}" WHERE product_id = ANY($1::uuid[])`,
        [ids],
      );
      for (const r of used.rows) keep(r.id, table_name);
    }
    for (const table of JSON_LISTS) {
      const lists = await db.query<{ lines: string }>(
        `SELECT lines::text AS lines FROM "${table}" WHERE lines::text <> '[]'`,
      );
      const text = lists.rows.map((r) => r.lines).join('\n');
      for (const id of ids) if (text.includes(id)) keep(id, table);
    }

    const codes = await db.query<{ product_id: string; barcode: string; units_per_scan: number }>(
      `SELECT product_id, barcode, units_per_scan FROM product_barcodes
       WHERE organization_id = $1 AND product_id = ANY($2::uuid[]) ORDER BY created_at, barcode`,
      [opts.storeId, ids],
    );
    const lists = await db.query<{ product_id: string; name: string }>(
      `SELECT DISTINCT i.product_id, s.name FROM custom_supplier_items i
       JOIN custom_suppliers s ON s.id = i.supplier_id AND s.organization_id = i.organization_id
       WHERE i.organization_id = $1 AND i.product_id = ANY($2::uuid[]) ORDER BY s.name`,
      [opts.storeId, ids],
    );
    const codesOf = (id: string) =>
      codes.rows
        .filter((c) => c.product_id === id)
        .map((c) => ({ barcode: c.barcode, unitsPerScan: c.units_per_scan }));
    const seen = (p: { id: string; name: string }): SeenProduct => ({
      id: p.id,
      name: p.name,
      barcodes: codesOf(p.id).map((c) => c.barcode),
      suppliers: lists.rows.filter((l) => l.product_id === p.id).map((l) => l.name),
    });
    const only = found.filter((p) => !why.has(p.id));
    const report: CleanupReport = {
      store: store.name,
      posName: store.pos_name,
      posProducts,
      detach: only.map(seen),
      skipped: found.filter((p) => why.has(p.id)).map((p) => ({ ...seen(p), why: why.get(p.id)! })),
      applied: false,
    };
    if (!opts.apply) {
      await db.query('ROLLBACK');
      return report;
    }
    if (!posProducts && !opts.withoutPosReport)
      throw new Error(
        'The POS sync has not said which products it has, so a product it just made could look like a supplier-only one. Run the sync report first (report_pos_products).',
      );
    for (const p of only) {
      // An item keeps its own name, picture, code and barcodes; what it lacks comes from the product.
      const items = await db.query<{ id: string }>(
        `UPDATE custom_supplier_items i SET
           product_id = NULL,
           supplier_name = COALESCE(i.supplier_name, p.name),
           image_key = COALESCE(NULLIF(i.image_key, ''), NULLIF(p.image_url, '')),
           product_code = COALESCE(i.product_code, p.product_code),
           barcodes = CASE WHEN i.barcodes = '[]'::jsonb THEN $3::jsonb ELSE i.barcodes END,
           version = i.version + 1, updated_at = now()
         FROM products p
         WHERE p.id = $2 AND p.organization_id = $1
           AND i.organization_id = $1 AND i.product_id = $2
         RETURNING i.id`,
        [opts.storeId, p.id, JSON.stringify(codesOf(p.id))],
      );
      await db.query(
        `UPDATE products SET deleted_at = now(), supplier_only_at = now(),
           version = version + 1, updated_at = now()
         WHERE organization_id = $1 AND id = $2`,
        [opts.storeId, p.id],
      );
      const log = (action: string, entity: string, id: string, before: object, after: object) =>
        db.query(
          `INSERT INTO audit_log (organization_id, actor_type, actor_id, action, entity, entity_id, before, after)
           VALUES ($1, 'user', $2, $3, $4, $5, $6, $7)`,
          [opts.storeId, SYSTEM, action, entity, id, JSON.stringify(before), JSON.stringify(after)],
        );
      for (const i of items.rows)
        await log(
          'custom_supplier_item.unlink',
          'custom_supplier_item',
          i.id,
          { productId: p.id },
          { productId: null, by: 'supplier_only_cleanup' },
        );
      await log(
        'product.supplier_only',
        'product',
        p.id,
        { deleted: false },
        { deleted: true, items: items.rows.map((i) => i.id) },
      );
    }
    await db.query('COMMIT');
    return { ...report, applied: true };
  } finally {
    await db.end();
  }
}
