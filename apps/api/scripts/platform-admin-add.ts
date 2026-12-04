/**
 * Store platform M0: makes an existing account a system admin, or revokes one.
 *   pnpm --filter @manorg/api platform-admin:add you@example.com [owner|support]
 *   pnpm --filter @manorg/api platform-admin:add you@example.com --revoke
 * Runs as the database owner (DATABASE_MIGRATION_URL); the API itself can never write this table.
 */
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { Client } from 'pg';

loadEnv({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

async function main() {
  const [email, arg] = process.argv.slice(2);
  if (!email) throw new Error('Usage: platform-admin:add <email> [owner|support|--revoke]');
  const url = process.env.DATABASE_MIGRATION_URL;
  if (!url) throw new Error('Set DATABASE_MIGRATION_URL (the database owner).');
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    const user = await db.query<{ id: string }>(
      'SELECT id FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL',
      [email],
    );
    const id = user.rows[0]?.id;
    if (!id) throw new Error(`No account uses ${email}. Register it first.`);
    if (arg === '--revoke') {
      await db.query('UPDATE platform_admins SET revoked_at = now() WHERE user_id = $1', [id]);
      console.log(`Revoked system admin: ${email}`);
      return;
    }
    const role = arg ?? 'owner';
    await db.query(
      `INSERT INTO platform_admins (user_id, role) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, revoked_at = NULL`,
      [id, role],
    );
    console.log(`System admin (${role}): ${email}`);
  } finally {
    await db.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
