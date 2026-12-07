import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { drizzle, type BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import * as schema from './schema';

/**
 * The one database layer (plan, section 4, "Moving later"): every query in the backend goes
 * through the handle opened here, so a change of host or database touches this file and the
 * schema, not the routes.
 */
export type Db = BunSQLiteDatabase<typeof schema>;

export interface Connection {
  db: Db;
  /** The raw SQLite handle, for what Drizzle does not cover (pragmas, `select 1`, backups). */
  sqlite: Database;
  close(): void;
}

/**
 * Opens (and creates) the SQLite file. `:memory:` gives a database that exists only while the
 * connection is open, which is what the tests use. WAL lets readers go on while a write happens
 * and lets a backup copy the file safely while it is in use; foreign keys are off in SQLite
 * unless asked for.
 */
export function openDatabase(path: string): Connection {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path, { create: true, strict: true });
  sqlite.run('PRAGMA journal_mode = WAL');
  sqlite.run('PRAGMA foreign_keys = ON');
  sqlite.run('PRAGMA busy_timeout = 5000');
  return { db: drizzle(sqlite, { schema }), sqlite, close: () => sqlite.close() };
}

type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * A transaction that reads and then writes, taking the write lock at the start. Another process
 * (a scheduled job, `jobs/index.ts`) writes to the same file, and a plain (deferred) transaction
 * that has read and then finds the file written to in between cannot upgrade: SQLite refuses at
 * once, whatever `busy_timeout` says. An immediate transaction waits its turn instead.
 */
export function writeTransaction<T>(
  connection: Pick<Connection, 'db'>,
  work: (tx: Transaction) => T,
): T {
  return connection.db.transaction(work, { behavior: 'immediate' });
}

/** Whether the database answers a query. The only thing a health check needs to know of it. */
export function databaseAnswers(connection: Pick<Connection, 'sqlite'>): boolean {
  try {
    return connection.sqlite.query('select 1 as ok').get() !== null;
  } catch {
    return false;
  }
}
