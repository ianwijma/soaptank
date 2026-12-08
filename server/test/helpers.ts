import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app';
import type { AuthConfig } from '../src/config';
import { openDatabase, type Connection } from '../src/db';
import { newId } from '../src/ids';
import { defaultMigrationsFolder, migrateDatabase } from '../src/migrate';
import { tanks, tankVersions, users } from '../src/schema';

/** A login configuration for tests: the real shape, fake values (no real secret anywhere). */
export const TEST_AUTH: AuthConfig = {
  gameOrigin: 'https://soaptank.wijma.cloud',
  apiOrigin: 'https://api-soaptank.wijma.cloud',
  discordClientId: '1234',
  discordClientSecret: 'a-fake-client-secret',
  secret: 'a-test-secret-that-is-at-least-32-characters-long',
  ownerDiscordId: '98765',
  behindCloudflare: false,
};

/** A database that lives only as long as the test: in memory, migrated, closed by `close`. */
export function throwawayDatabase(): Connection {
  const connection = openDatabase(':memory:');
  migrateDatabase(connection);
  return connection;
}

/** A fixed clock for rows: 2026-12-07 00:00 UTC. */
export const NOW = 1796601600000;

/** A user row, with the fields a test does not care about filled in. */
export function addUser(connection: Connection, values: Partial<typeof users.$inferInsert> = {}) {
  const row = { id: newId(), createdAt: NOW, ...values };
  connection.db.insert(users).values(row).run();
  return row.id;
}

/** A tank with its first version, in one transaction, as publishing will do it. */
export function addTank(
  connection: Connection,
  ownerId: string,
  values: { id?: string; name?: string; tier?: number; enemy?: boolean; player?: boolean } = {},
) {
  const id = values.id ?? newId();
  connection.db.transaction((tx) => {
    tx.insert(tanks)
      .values({
        id,
        ownerId,
        name: values.name ?? 'Test tank',
        latestVersion: 1,
        createdAt: NOW,
        updatedAt: NOW,
      })
      .run();
    tx.insert(tankVersions)
      .values({
        tankId: id,
        version: 1,
        code: 'ST2.example',
        usableAsEnemy: values.enemy ?? true,
        usableByPlayer: values.player ?? false,
        publishedAt: NOW,
        tier: values.tier ?? 1,
        stats: '{}',
        statsVersion: 1,
      })
      .run();
  });
  return id;
}

/** An app on a throwaway database. */
export function throwawayApp() {
  const connection = throwawayDatabase();
  return { app: createApp(connection), connection };
}

/**
 * A copy of the migrations folder, in `into`, that stops after the first `count` migrations: the
 * database as it was before a later migration, for a test of that migration.
 */
export function migrationsUpTo(count: number, into: string): string {
  const source = defaultMigrationsFolder();
  const journal = JSON.parse(readFileSync(join(source, 'meta', '_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  const kept = journal.entries.slice(0, count);
  mkdirSync(join(into, 'meta'), { recursive: true });
  for (const entry of kept)
    copyFileSync(join(source, `${entry.tag}.sql`), join(into, `${entry.tag}.sql`));
  writeFileSync(join(into, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries: kept }));
  return into;
}

/** A fresh directory for a test that needs a real file; `remove` deletes it. */
export function throwawayDirectory() {
  const path = mkdtempSync(join(tmpdir(), 'soaptank-server-'));
  return { path, remove: () => rmSync(path, { recursive: true, force: true }) };
}
