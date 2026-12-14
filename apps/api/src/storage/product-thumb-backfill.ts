import { Client } from 'pg';
import { smallProductPhoto } from './product-thumb';
import { CONTENT_TYPES, productThumbKey } from './storage-keys';

/**
 * Decided 2026-12-14: copies for product pictures stored before small copies existed.
 * Originals are never written. A picture that cannot be read is counted and left as it was.
 * Logs belong to the caller and are counts only.
 */
export interface ThumbCounts {
  seen: number;
  already: number;
  made: number;
  missing: number;
  failed: number;
  skipped: number;
}

export interface ThumbStorage {
  exists(key: string): Promise<boolean>;
  read(key: string): Promise<Buffer | null>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
}

export async function backfillProductThumbs(
  storage: ThumbStorage,
  keys: readonly string[],
  opts?: { dryRun?: boolean },
): Promise<ThumbCounts> {
  const dryRun = opts?.dryRun === true;
  const counts: ThumbCounts = {
    seen: 0,
    already: 0,
    made: 0,
    missing: 0,
    failed: 0,
    skipped: 0,
  };
  const seen = new Set<string>();
  for (const key of keys) {
    if (!key || seen.has(key)) continue;
    seen.add(key);
    counts.seen += 1;
    const small = productThumbKey(key);
    if (!small) {
      counts.skipped += 1;
      continue;
    }
    if (await storage.exists(small)) {
      counts.already += 1;
      continue;
    }
    const original = await storage.read(key);
    if (!original) {
      counts.missing += 1;
      continue;
    }
    if (dryRun) {
      counts.made += 1;
      continue;
    }
    const body = await smallProductPhoto(original);
    if (!body) {
      counts.failed += 1;
      continue;
    }
    await storage.put(small, body, CONTENT_TYPES.webp);
    counts.made += 1;
  }
  return counts;
}

/** Every product picture key, from the owner connection so row-level security does not hide rows. */
export async function loadProductImageKeys(): Promise<string[]> {
  const url = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_MIGRATION_URL or DATABASE_URL.');
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    const rows = await db.query<{ key: string }>(
      `SELECT image_url AS key FROM products WHERE image_url <> ''
       UNION
       SELECT u.key
       FROM products AS p
       CROSS JOIN LATERAL unnest(p.more_image_keys) AS u(key)
       WHERE u.key <> ''`,
    );
    return rows.rows.map((r) => r.key);
  } finally {
    await db.end();
  }
}

export function thumbCountLine(counts: ThumbCounts, dryRun = false): string {
  return (
    `${dryRun ? 'Dry run.' : 'Done.'} seen=${counts.seen} made=${counts.made} ` +
    `already=${counts.already} missing=${counts.missing} failed=${counts.failed} ` +
    `skipped=${counts.skipped}`
  );
}
