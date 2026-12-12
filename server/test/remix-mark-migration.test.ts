import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { openDatabase } from '../src/db';
import { migrateDatabase } from '../src/migrate';
import { migrationsUpTo, throwawayDirectory } from './helpers';

/**
 * Migrations 0017 and 0018 add the remix mark to the account's library tanks and to published tanks
 * (decision 71). A database that already holds rows keeps every one, with no mark, and the checks
 * hold the parts of a mark together.
 */
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function olderDatabase() {
  const dir = throwawayDirectory();
  cleanups.push(dir.remove);
  const connection = openDatabase(join(dir.path, 'soaptank.sqlite'));
  cleanups.push(() => connection.close());
  migrateDatabase(connection, migrationsUpTo(16, join(dir.path, 'old-migrations')));
  const { sqlite } = connection;
  sqlite.run("insert into users (id, role, created_at) values ('u1', 'player', 1)");
  sqlite.run(
    "insert into library_tanks (id, user_id, name, code, created_at) values ('l1', 'u1', 'Mine', 'ST2.x', 1)",
  );
  // The tank points at its latest version, checked at the commit: both go in one transaction.
  sqlite.run('begin');
  sqlite.run(
    "insert into tanks (id, owner_id, name, latest_version, created_at, updated_at) values ('t1', 'u1', 'Foam', 1, 1, 1)",
  );
  sqlite.run(
    "insert into tank_versions (tank_id, version, code, usable_as_enemy, usable_by_player, published_at, tier, stats, stats_version) values ('t1', 1, 'ST2.x', 1, 1, 1, 1, '{}', 1)",
  );
  sqlite.run('commit');
  return connection;
}

describe('migration 0017 (library_tanks remix mark)', () => {
  test('existing tanks survive with no mark; the columns hold a mark together', () => {
    const connection = olderDatabase();
    migrateDatabase(connection);
    const { sqlite } = connection;

    expect(sqlite.query('select * from library_tanks').all()).toEqual([
      {
        id: 'l1',
        user_id: 'u1',
        name: 'Mine',
        code: 'ST2.x',
        created_at: 1,
        kept_maker: null,
        kept_build: null,
        remix_kind: null,
        remix_of: null,
        remix_version: null,
        remix_name: null,
      },
    ]);
    const add = (parts: string) =>
      sqlite.run(
        `insert into library_tanks (id, user_id, name, code, created_at, remix_kind, remix_of, remix_version, remix_name) values ('l2', 'u1', 'R', 'ST2.x', 2, ${parts})`,
      );
    for (const bad of [
      "'other', 'a', null, null",
      "'builtin', null, null, null",
      "'builtin', 'a', 1, null",
      "'builtin', 'a', null, 'Name'",
      "'workshop', 'a', null, 'Name'",
      "'workshop', 'a', 0, 'Name'",
      "'workshop', 'a', 1, null",
      "'workshop', null, 1, 'Name'",
      "null, 'a', null, null",
      'null, null, 1, null',
      "null, null, null, 'Name'",
    ])
      expect(() => add(bad), bad).toThrow();
    expect(() => add("'builtin', 'a', null, null")).not.toThrow();
    sqlite.run("delete from library_tanks where id = 'l2'");
    expect(() => add("'workshop', 'a', 3, 'Name'")).not.toThrow();
    sqlite.run("delete from library_tanks where id = 'l2'");
    expect(() => add('null, null, null, null')).not.toThrow();
  });
});

describe('migration 0018 (tanks remix mark)', () => {
  test('existing tanks survive with no mark; the columns hold a mark together', () => {
    const connection = olderDatabase();
    migrateDatabase(connection);
    const { sqlite } = connection;

    expect(
      sqlite
        .query('select id, remix_of_tank_id, remix_of_version, remix_of_builtin from tanks')
        .all(),
    ).toEqual([
      { id: 't1', remix_of_tank_id: null, remix_of_version: null, remix_of_builtin: null },
    ]);
    const add = (parts: string, id = 't2') => {
      sqlite.run('begin');
      try {
        sqlite.run(
          `insert into tanks (id, owner_id, name, latest_version, created_at, updated_at, remix_of_tank_id, remix_of_version, remix_of_builtin) values ('${id}', 'u1', 'Remix', 1, 2, 2, ${parts})`,
        );
        sqlite.run(
          `insert into tank_versions (tank_id, version, code, usable_as_enemy, usable_by_player, published_at, tier, stats, stats_version) values ('${id}', 1, 'ST2.x', 1, 1, 2, 1, '{}', 1)`,
        );
        sqlite.run('commit');
      } catch (error) {
        sqlite.run('rollback');
        throw error;
      }
    };
    for (const bad of [
      "'t1', null, null",
      "'t1', 0, null",
      "'t1', 1, 'some-built-in'",
      'null, 1, null',
      "null, 1, 'some-built-in'",
      "'missing', 1, null",
    ])
      expect(() => add(bad), bad).toThrow();
    expect(() => add("'t1', 1, null")).not.toThrow();
    expect(() => add("null, null, 'some-built-in'", 't3')).not.toThrow();
  });
});
