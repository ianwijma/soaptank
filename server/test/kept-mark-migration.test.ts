import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { openDatabase } from '../src/db';
import { migrateDatabase } from '../src/migrate';
import { migrationsUpTo, throwawayDirectory } from './helpers';

/**
 * Migration 0016 adds the kept mark to the account's own library tanks (decisions 208 and 210). A
 * database that already holds private tanks keeps every row, with no mark, and the new build column
 * refuses what is not a build identity.
 */
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('migration 0016 (library_tanks kept mark)', () => {
  test('existing tanks survive with no mark; the build column has its check', () => {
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

    migrateDatabase(connection);

    expect(sqlite.query('select * from library_tanks').all()).toEqual([
      {
        id: 'l1',
        user_id: 'u1',
        name: 'Mine',
        code: 'ST2.x',
        created_at: 1,
        kept_maker: null,
        kept_build: null,
        // Added by migration 0017, which runs after this one.
        remix_kind: null,
        remix_of: null,
        remix_version: null,
        remix_name: null,
      },
    ]);
    const add = (build: string) =>
      sqlite.run(
        `insert into library_tanks (id, user_id, name, code, created_at, kept_maker, kept_build) values ('l2', 'u1', 'Kept', 'ST2.x', 2, 'Maker', ${build})`,
      );
    for (const bad of [
      "'nope'",
      "'A1B2C3D4E5F60718293A4B5C6D7E8F90'",
      "'a1b2c3d4e5f60718293a4b5c6d7e8f9'",
      "'a1b2c3d4e5f60718293a4b5c6d7e8f900'",
      "'a1b2c3d4e5f60718293a4b5c6d7e8f9g'",
    ])
      expect(() => add(bad), bad).toThrow();
    expect(() => add("'a1b2c3d4e5f60718293a4b5c6d7e8f90'")).not.toThrow();
  });
});
