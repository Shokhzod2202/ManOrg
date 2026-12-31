/**
 * Decided 2026-12-30: infra/backup/backup.sh, run against a PostgreSQL of its own. A backup counts only
 * after it was restored, and nothing here may ever write to the live database.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  chownSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PG = '/usr/lib/postgresql';
const SCRIPT = resolve(process.cwd(), '../../infra/backup/backup.sh');
// Any installed server will do: GitHub's machines have 18, the store's container has 16.
const BIN =
  process.env.TEST_PG_BIN ??
  (existsSync(PG) ? readdirSync(PG) : [])
    .sort((x, y) => Number(y) - Number(x))
    .map((v) => join(PG, v, 'bin'))
    .find((b) => existsSync(join(b, 'initdb'))) ??
  '';
const available = BIN !== '';
const root = process.getuid?.() === 0;
let dir = '';
let backups = '';
let env: NodeJS.ProcessEnv;

/** PostgreSQL refuses to run as root. */
const asPg = (cmd: string) =>
  root
    ? execFileSync('su', ['postgres', '-s', '/bin/sh', '-c', cmd], { stdio: 'pipe' })
    : execFileSync('sh', ['-c', cmd], { stdio: 'pipe' });
const sql = (q: string, db = 'manorg') =>
  execFileSync('psql', ['-XAtq', '-v', 'ON_ERROR_STOP=1', '-d', db, '-c', q], { env })
    .toString()
    .trim();
const backup = (args: string[], more: NodeJS.ProcessEnv = {}) => {
  const r = spawnSync('sh', [SCRIPT, ...args], { env: { ...env, ...more }, encoding: 'utf8' });
  return { ok: r.status === 0, text: r.stdout + r.stderr };
};
const dumps = () => readdirSync(backups).filter((f) => f.endsWith('.dump') && !f.startsWith('.'));

describe.skipIf(!available && !process.env.CI)('the daily database backup', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'backup-test-'));
    chmodSync(dir, 0o755);
    const data = join(dir, 'pg');
    mkdirSync(data);
    if (root) chownSync(data, Number(execFileSync('id', ['-u', 'postgres'])), 0);
    asPg(`${BIN}/initdb -D ${data}/db -U postgres -A trust -E UTF8 --no-sync`);
    asPg(
      `${BIN}/pg_ctl -D ${data}/db -w -l ${data}/log -o "-c listen_addresses='' -k ${data} -c fsync=off" start`,
    );
    backups = join(dir, 'backups');
    env = {
      PATH: `${BIN}:${process.env.PATH}`,
      BACKUP_PG_BIN: BIN,
      PGHOST: data,
      PGUSER: 'postgres',
      BACKUP_DIR: backups,
    };
    sql('CREATE ROLE manorg_owner LOGIN', 'postgres');
    sql('CREATE ROLE manorg_app LOGIN', 'postgres');
    sql('CREATE DATABASE manorg OWNER manorg_owner', 'postgres');
    sql(`
      CREATE TABLE _prisma_migrations (id text, finished_at timestamptz);
      INSERT INTO _prisma_migrations VALUES ('1', now()), ('2', now());
      CREATE TABLE orders (id int PRIMARY KEY, organization_id int, note text);
      INSERT INTO orders SELECT n, n % 3, '김치 ' || n FROM generate_series(1, 500) n;
      CREATE TABLE nothing_yet (id int);
      ALTER TABLE orders OWNER TO manorg_owner;
      ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
      ALTER TABLE orders FORCE ROW LEVEL SECURITY;
      CREATE POLICY one ON orders TO manorg_app USING (organization_id = 1);
      GRANT SELECT ON orders, _prisma_migrations TO manorg_app;
    `);
  }, 60_000);

  afterAll(() => {
    if (!dir) return;
    asPg(`${BIN}/pg_ctl -D ${dir}/pg/db -m immediate stop`);
    rmSync(dir, { recursive: true, force: true });
  });

  it('saves a backup only after it was restored, and says so', () => {
    expect(backup(['healthy']).ok).toBe(false);
    const files = join(dir, 'pictures');
    mkdirSync(files);
    writeFileSync(join(files, 'a.jpg'), 'picture');
    const r = backup(['run'], { BACKUP_FILES_DIR: files });
    expect(r.text).toContain('2 tables with data came back');
    expect(r.ok).toBe(true);
    expect(dumps()).toHaveLength(1);
    expect(readFileSync(join(backups, 'files/a.jpg'), 'utf8')).toBe('picture');
    expect(backup(['healthy']).ok).toBe(true);
    // A picture removed from the app stays in the backup.
    rmSync(join(files, 'a.jpg'));
    expect(backup(['run'], { BACKUP_FILES_DIR: files }).ok).toBe(true);
    expect(existsSync(join(backups, 'files/a.jpg'))).toBe(true);
  }, 60_000);

  it('refuses a user that row-level security hides rows from', () => {
    const before = dumps().length;
    for (const PGUSER of ['manorg_app', 'manorg_owner']) {
      const r = backup(['run'], { PGUSER });
      expect(r.ok).toBe(false);
      expect(r.text).toContain('cannot see every row');
    }
    expect(dumps()).toHaveLength(before);
  });

  it('restores into a new database, with every row, and never over an old one', () => {
    const file = join(backups, dumps()[0]!);
    expect(backup(['restore-to', file, 'manorg']).text).toContain('exists already');
    expect(sql('SELECT count(*) FROM orders')).toBe('500');
    const r = backup(['restore-to', file, 'manorg_again']);
    expect(r.text).toContain('OK restored');
    const again = (q: string) => sql(q, 'manorg_again');
    expect(again('SELECT count(*) FROM orders')).toBe('500');
    expect(again('SELECT note FROM orders WHERE id = 7')).toBe('김치 7');
    // The rules that keep organizations apart come back too.
    expect(again("SELECT relforcerowsecurity FROM pg_class WHERE relname = 'orders'")).toBe('t');
    expect(again('SET ROLE manorg_app; SELECT count(*) FROM orders')).toBe('167');
  }, 60_000);

  it('a broken dump is never kept as a backup', () => {
    // A pg_dump that writes half a file, as when the disk is full.
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const real = execFileSync('which', ['pg_dump']).toString().trim();
    writeFileSync(
      join(bin, 'pg_dump'),
      `#!/bin/sh\n${real} "$@"\nfor f; do last=$f; done\nhead -c 900 "$last" > "$last.x" && mv "$last.x" "$last"\n`,
      { mode: 0o755 },
    );
    const before = dumps().length;
    // The script puts PostgreSQL's own folder first, so the fake goes in through BACKUP_PG_BIN.
    const r = backup(['run'], { BACKUP_PG_BIN: bin });
    expect(r.ok).toBe(false);
    expect(r.text).toContain('could not be restored');
    expect(dumps()).toHaveLength(before);
  }, 60_000);

  it('removes backups after 30 days but always keeps the seven newest', () => {
    const old = new Date(Date.now() - 40 * 86_400_000);
    for (const f of dumps()) rmSync(join(backups, f));
    for (let n = 10; n < 20; n++) {
      const f = join(backups, `manorg-202601${n}-033000.dump`);
      writeFileSync(f, 'old');
      utimesSync(f, old, old);
    }
    writeFileSync(join(backups, 'my-own-note.dump'), 'not ours');
    utimesSync(join(backups, 'my-own-note.dump'), old, old);
    expect(backup(['run']).ok).toBe(true);
    const left = dumps().sort();
    expect(left).toContain('my-own-note.dump');
    expect(left.filter((f) => f.startsWith('manorg-2026011'))).toHaveLength(6);
    expect(left).toHaveLength(8);
  }, 60_000);
});
