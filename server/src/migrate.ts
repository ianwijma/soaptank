import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import type { Connection } from './db';

/**
 * Where the migrations are: next to this file when run from source (`server/src/migrations`), and
 * next to the bundle in the container (`/app/migrations`, copied by the Dockerfile).
 */
export function defaultMigrationsFolder(): string {
  return join(import.meta.dir, 'migrations');
}

/**
 * Brings the database up to date: every migration not yet recorded runs, in order, in one
 * transaction, and a database that is up to date is left as it is. Run it before serving.
 */
export function migrateDatabase(
  connection: Pick<Connection, 'db'>,
  migrationsFolder = defaultMigrationsFolder(),
): void {
  if (!existsSync(migrationsFolder))
    throw new Error(`The migrations folder ${migrationsFolder} is missing.`);
  migrate(connection.db, { migrationsFolder });
}
