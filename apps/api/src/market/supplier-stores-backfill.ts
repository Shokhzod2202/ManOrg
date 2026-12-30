import { Client } from 'pg';

export interface StoreCounts {
  /** Suppliers another store has copied. */
  copied: number;
  /** Of those, the ones whose count was too low and was raised (or would be, on a dry run). */
  raised: number;
}

/**
 * Counts the stores that copied a Manual supplier before `added_count` existed. It reads one
 * organization at a time (row-level security stays on) and writes only that one number, and only
 * upwards, so running it again changes nothing.
 */
export async function backfillSupplierStores(opts?: { dryRun?: boolean }): Promise<StoreCounts> {
  const url = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_MIGRATION_URL or DATABASE_URL.');
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query(opts?.dryRun ? 'BEGIN TRANSACTION READ ONLY' : 'BEGIN');
    // Organizations are listed for a signed-in person; this id belongs to nobody.
    await db.query(`SELECT set_config('app.user_id', $1, true)`, [
      '00000000-0000-0000-0000-000000000000',
    ]);
    const orgs = (await db.query<{ id: string }>('SELECT id FROM organizations ORDER BY id')).rows;
    const enter = (id: string) =>
      db.query(`SELECT set_config('app.organization_id', $1, true)`, [id]);
    const stores = new Map<string, number>();
    for (const org of orgs) {
      await enter(org.id);
      const copies = await db.query<{ id: string }>(
        `SELECT DISTINCT copied_from_id AS id FROM custom_suppliers
         WHERE organization_id = $1 AND copied_from_id IS NOT NULL`,
        [org.id],
      );
      for (const c of copies.rows) stores.set(c.id, (stores.get(c.id) ?? 0) + 1);
    }
    let raised = 0;
    for (const org of stores.size ? orgs : []) {
      await enter(org.id);
      const low = await db.query<{ id: string; added_count: number }>(
        `SELECT id, added_count FROM custom_suppliers
         WHERE organization_id = $1 AND id = ANY($2::uuid[])`,
        [org.id, [...stores.keys()]],
      );
      for (const s of low.rows) {
        const n = stores.get(s.id)!;
        if (s.added_count >= n) continue;
        raised += 1;
        if (opts?.dryRun) continue;
        await db.query(
          `UPDATE custom_suppliers SET added_count = $3
           WHERE organization_id = $1 AND id = $2 AND added_count < $3`,
          [org.id, s.id, n],
        );
      }
    }
    await db.query('COMMIT');
    return { copied: stores.size, raised };
  } finally {
    await db.end();
  }
}
