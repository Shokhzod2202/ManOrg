/**
 * Issue #13: makes the 256 px copy of every profile picture uploaded before small copies existed.
 *   pnpm --filter @manorg/api avatars:backfill            # make the missing copies
 *   pnpm --filter @manorg/api avatars:backfill --dry-run  # only count them
 *
 * Safe on the live database: it only reads `users.avatar_key` and writes new files next to the
 * originals (`<id>.thumb.<uuid>.webp`). It changes no row and deletes or overwrites no file, so
 * running it again does nothing new. Needs the same storage settings as the API.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { Client } from 'pg';
import { smallAvatar } from '../src/storage/avatar-image';
import { CONTENT_TYPES, thumbKey } from '../src/storage/storage-keys';
import { StorageService } from '../src/storage/storage.service';

loadEnv({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const url = process.env.DATABASE_MIGRATION_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_MIGRATION_URL or DATABASE_URL.');
  // Storage settings are read here, after the .env file was loaded.
  const storage = new StorageService();
  const db = new Client({ connectionString: url });
  await db.connect();
  const counts = { avatars: 0, already: 0, made: 0, missing: 0, failed: 0 };
  try {
    const rows = await db.query<{ avatar_key: string }>(
      'SELECT DISTINCT avatar_key FROM users WHERE avatar_key IS NOT NULL',
    );
    for (const { avatar_key: key } of rows.rows) {
      counts.avatars += 1;
      const small = thumbKey(key);
      if (!small) continue;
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
      const body = await smallAvatar(original);
      if (!body) {
        counts.failed += 1;
        console.warn(`Could not shrink ${key}; it stays as it was.`);
        continue;
      }
      await storage.put(small, body, CONTENT_TYPES.webp);
      counts.made += 1;
      console.log(`${key}: ${original.length} → ${body.length} bytes`);
    }
  } finally {
    await db.end();
  }
  console.log(
    `${dryRun ? 'Dry run: would make' : 'Made'} ${counts.made} small copies; ${counts.already} already had one, ` +
      `${counts.missing} originals not found, ${counts.failed} failed, ${counts.avatars} pictures in all.`,
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
