import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import type { Connection } from './db';
import { backfillHandleKeys } from './handle-key';

/**
 * Where the migrations are: next to this file when run from source (`server/src/migrations`), and
 * next to the bundle in the container (`/app/migrations`, copied by the Dockerfile).
 */
export function defaultMigrationsFolder(): string {
  return join(import.meta.dir, 'migrations');
}

let known: number | undefined;

/** How many migrations this program has (the journal next to it): what an up-to-date file has run. */
export function knownMigrationCount(): number {
  known ??= (
    JSON.parse(readFileSync(join(defaultMigrationsFolder(), 'meta', '_journal.json'), 'utf8')) as {
      entries: unknown[];
    }
  ).entries.length;
  return known;
}

/**
 * Brings the database up to date: every migration not yet recorded runs, in order, in one
 * transaction, and a database that is up to date is left as it is. Run it before serving.
 *
 * Note for a later migration: it runs inside that transaction with foreign keys on, and SQLite
 * ignores `PRAGMA foreign_keys = OFF` inside a transaction. Rebuilding a table that other tables
 * point to (drop and recreate) can therefore fail on their keys; add a column or an index instead,
 * or run that migration outside this runner on purpose.
 */
export function migrateDatabase(
  connection: Pick<Connection, 'db'>,
  migrationsFolder = defaultMigrationsFolder(),
): void {
  if (!existsSync(migrationsFolder))
    throw new Error(`The migrations folder ${migrationsFolder} is missing.`);
  migrate(connection.db, { migrationsFolder });
  // What SQL cannot do: the handles of accounts older than the handle key get theirs, or the start
  // stops because two of them are one (`handle-key.ts`).
  backfillHandleKeys(connection);
}
