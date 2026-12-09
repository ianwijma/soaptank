import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { openDatabase } from '../src/db';
import { migrateDatabase } from '../src/migrate';
import { migrationsUpTo, throwawayDirectory } from './helpers';

/**
 * Migration 0014 adds the table of the account's subscriptions (decision 185). A database that
 * already holds accounts, tanks and private library tanks must keep every row, and the new table
 * must refuse what the rules refuse.
 */
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('migration 0014 (library_subscriptions)', () => {
  test('existing rows survive; the new table has its checks, keys and index', () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const connection = openDatabase(join(dir.path, 'soaptank.sqlite'));
    cleanups.push(() => connection.close());
    migrateDatabase(connection, migrationsUpTo(14, join(dir.path, 'old-migrations')));
    const { sqlite } = connection;
    expect(
      sqlite.query("select name from sqlite_master where name = 'library_subscriptions'").all(),
    ).toEqual([]);
    sqlite.run("insert into users (id, role, created_at) values ('u1', 'player', 1)");
    // A tank and its versions go in together (the tank's latest version is a deferred key).
    sqlite.transaction(() => {
      sqlite.run(
        "insert into tanks (id, owner_id, name, latest_version, created_at, updated_at) values ('t1', 'u1', 'Foam', 2, 1, 1)",
      );
      for (const version of [1, 2])
        sqlite.run(
          `insert into tank_versions (tank_id, version, code, usable_as_enemy, usable_by_player, published_at, tier, stats, stats_version) values ('t1', ${version}, 'ST2.x', 1, 0, 1, 1, '{}', 1)`,
        );
    })();
    sqlite.run(
      "insert into library_tanks (id, user_id, name, code, created_at) values ('l1', 'u1', 'Mine', 'ST2.x', 1)",
    );

    migrateDatabase(connection);

    expect(sqlite.query('select id from users').all()).toEqual([{ id: 'u1' }]);
    expect(sqlite.query('select id from tanks').all()).toEqual([{ id: 't1' }]);
    expect(sqlite.query('select id from library_tanks').all()).toEqual([{ id: 'l1' }]);
    const add = (values: string) =>
      sqlite.run(
        `insert into library_subscriptions (user_id, tank_id, version, seen_version, pack, created_at, changed_at) values ${values}`,
      );
    add("('u1', 't1', 1, 2, '2026-12-04', 5, 6)");
    expect(sqlite.query('select * from library_subscriptions').all()).toEqual([
      {
        user_id: 'u1',
        tank_id: 't1',
        version: 1,
        seen_version: 2,
        pack: '2026-12-04',
        created_at: 5,
        changed_at: 6,
      },
    ]);
    // One row for an account and a tank; a tank, an account and a version that exist; a seen
    // version not below the held one; a pack that is a date or nothing.
    expect(() => add("('u1', 't1', 2, 2, null, 5, 6)")).toThrow();
    sqlite.run('delete from library_subscriptions');
    for (const bad of [
      "('u1', 'nope', 1, 1, null, 5, 6)",
      "('nobody', 't1', 1, 1, null, 5, 6)",
      "('u1', 't1', 3, 3, null, 5, 6)",
      "('u1', 't1', 0, 1, null, 5, 6)",
      "('u1', 't1', 2, 1, null, 5, 6)",
      "('u1', 't1', 1, 1, 'Friday', 5, 6)",
      "('u1', 't1', 1, 1, '2026-12-4x', 5, 6)",
      "('u1', 't1', 1, 1, null, null, 6)",
    ])
      expect(() => add(bad), bad).toThrow();
    expect(() => add("('u1', 't1', 1, 1, null, 5, 6)")).not.toThrow();
    const indexes = sqlite
      .query<{ name: string }, []>("pragma index_list('library_subscriptions')")
      .all()
      .map((index) => index.name);
    expect(indexes).toContain('library_subscriptions_user_idx');
  });
});
