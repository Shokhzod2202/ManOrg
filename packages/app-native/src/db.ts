import type { CopyStore, Job, JobStore } from '@manorg/app-core';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { deleteDatabaseSync, openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import type { LocalDb } from './db-types';
import { app } from './setup';

/**
 * What the phone keeps, in one encrypted database (SQLCipher): settings, the last copy of each
 * list, scans waiting for a signal and the current pass. Its key is made on this phone and lives in
 * the phone's Keychain or Keystore, so a copied file is unreadable.
 */
const file = () => `${app().id}.db`;
const keyName = () => `${app().id}.db.key`;
const KEEP = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

function secretKey(): string {
  const saved = SecureStore.getItem(keyName(), KEEP);
  if (saved && /^[0-9a-f]{64}$/.test(saved)) return saved;
  const bytes = Crypto.getRandomBytes(32);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  SecureStore.setItem(keyName(), hex, KEEP);
  return hex;
}

let opened: SQLiteDatabase | null = null;

function open(): SQLiteDatabase {
  const db = openDatabaseSync(file());
  opened = db;
  db.execSync(`PRAGMA key = "x'${secretKey()}'"`);
  // Fails here when the file was made with another key.
  db.execSync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS copies (k TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (
      n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, scope TEXT NOT NULL,
      body TEXT NOT NULL, at INTEGER NOT NULL
    );
  `);
  return db;
}

function openSafely(): SQLiteDatabase {
  try {
    return open();
  } catch {
    // The key is gone (a phone restored from a backup): the copies cannot be read, so start again.
    // Everything in here is also on the server, except scans that were still waiting.
    opened?.closeSync();
    deleteDatabaseSync(file());
    return open();
  }
}

let ready: SQLiteDatabase | null = null;
/** Opened when first needed. */
const sql = (): SQLiteDatabase => (ready ??= openSafely());

const copies: CopyStore = {
  async read(k) {
    const row = await sql().getFirstAsync<{ v: string; at: number }>(
      'SELECT v, at FROM copies WHERE k = ?',
      k,
    );
    return row ? { value: row.v, savedAt: row.at } : null;
  },
  async write(k, row) {
    await sql().runAsync(
      'INSERT INTO copies (k, v, at) VALUES (?, ?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v, at = excluded.at',
      k,
      row.value,
      row.savedAt,
    );
  },
  async clear() {
    await sql().runAsync('DELETE FROM copies');
  },
};

const jobs: JobStore = {
  async all() {
    const rows = await sql().getAllAsync<{ id: string; scope: string; body: string; at: number }>(
      'SELECT id, scope, body, at FROM jobs ORDER BY n',
    );
    return rows.map((r): Job => ({
      id: r.id,
      scope: r.scope,
      body: JSON.parse(r.body),
      createdAt: r.at,
    }));
  },
  async add(j) {
    await sql().runAsync(
      'INSERT OR IGNORE INTO jobs (id, scope, body, at) VALUES (?, ?, ?, ?)',
      j.id,
      j.scope,
      JSON.stringify(j.body),
      j.createdAt,
    );
  },
  async remove(id) {
    await sql().runAsync('DELETE FROM jobs WHERE id = ?', id);
  },
  async clear() {
    await sql().runAsync('DELETE FROM jobs');
  },
};

export const db: LocalDb = {
  copies,
  jobs,
  get: (k) => sql().getFirstSync<{ v: string }>('SELECT v FROM kv WHERE k = ?', k)?.v ?? null,
  set(k, v) {
    if (v === null) sql().runSync('DELETE FROM kv WHERE k = ?', k);
    else
      sql().runSync(
        'INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v',
        k,
        v,
      );
  },
};
