import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/**
 * Server-side data layer (SQLite via node:sqlite).
 * Single connection on globalThis so Next.js dev hot-reload reuses it.
 * All tenant-owned tables carry workspace_id; every query MUST scope by it.
 */

declare global {
  // eslint-disable-next-line no-var
  var __salesos_db: DatabaseSync | undefined;
}

const DATA_DIR = path.join(process.cwd(), 'data');

// Resolved lazily so tests can set SALESOS_DB_PATH before the first query
// (ESM imports run before the test body, so module-level resolution would be too early).
function dbPath(): string {
  return process.env.SALESOS_DB_PATH || path.join(DATA_DIR, 'salesos.db');
}

function open(): DatabaseSync {
  const file = dbPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  const schema = fs.readFileSync(path.join(process.cwd(), 'src/lib/schema.sql'), 'utf8');
  db.exec(schema);
  return db;
}

export function db(): DatabaseSync {
  if (!globalThis.__salesos_db) {
    globalThis.__salesos_db = open();
  }
  return globalThis.__salesos_db;
}

export type Row = Record<string, unknown>;

/**
 * node:sqlite returns null-prototype objects which Next.js RSC serialization
 * rejects when passed to client components — normalize to plain objects.
 */
function plain<T>(row: unknown): T {
  return { ...(row as object) } as T;
}

export function all<T = Row>(sql: string, ...params: unknown[]): T[] {
  return db().prepare(sql).all(...toParams(params)).map((r) => plain<T>(r));
}

export function get<T = Row>(sql: string, ...params: unknown[]): T | undefined {
  const r = db().prepare(sql).get(...toParams(params));
  return r === undefined ? undefined : plain<T>(r);
}

export function run(sql: string, ...params: unknown[]): { changes: number } {
  const r = db().prepare(sql).run(...toParams(params));
  return { changes: Number(r.changes) };
}

/** Insert helper that coerces booleans/undefined for node:sqlite. */
export function insert(table: string, values: Row): void {
  const cols = Object.keys(values);
  const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  run(sql, ...cols.map((c) => enc(values[c])));
}

export function enc(v: unknown): string | number | null {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v;
  return String(v);
}

type SqlValue = string | number | bigint | null | Uint8Array;

function toParams(params: unknown[]): SqlValue[] {
  return params.map((p) => (p === undefined ? null : p as SqlValue));
}

export function newId(prefix = ''): string {
  const raw = crypto.randomUUID();
  return prefix ? `${prefix}_${raw.slice(0, 12)}` : raw;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Run a function inside a transaction (node:sqlite has no managed tx). */
export function tx<T>(fn: () => T): T {
  db().exec('BEGIN');
  try {
    const out = fn();
    db().exec('COMMIT');
    return out;
  } catch (e) {
    db().exec('ROLLBACK');
    throw e;
  }
}

export function isSeeded(): boolean {
  const r = get<{ n: number }>('SELECT COUNT(*) AS n FROM users');
  return (r?.n ?? 0) > 0;
}
