import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type SqliteDb = DatabaseSync;

let singletonDb: SqliteDb | null = null;

export function openDatabase(dbPath: string): SqliteDb {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

export function getDatabase(dbPath: string): SqliteDb {
  if (!singletonDb) {
    singletonDb = openDatabase(dbPath);
  }
  return singletonDb;
}

export function closeDatabase(): void {
  if (singletonDb) {
    singletonDb.close();
    singletonDb = null;
  }
}

/**
 * Executes a callback inside an atomic SQLite IMMEDIATE transaction.
 * Acquiring the RESERVED write lock up front eliminates read-then-write
 * race conditions between concurrent booking requests.
 */
export function runImmediateTransaction<T>(db: SqliteDb, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if SQLite already auto-rolled back.
    }
    throw err;
  }
}
