import { afterEach, describe, expect, test } from 'bun:test';
import { getTableName, is } from 'drizzle-orm';
import { getTableConfig, SQLiteTable, type AnySQLiteTable } from 'drizzle-orm/sqlite-core';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase } from '../src/db';
import { defaultMigrationsFolder, migrateDatabase } from '../src/migrate';
import * as schema from '../src/schema';
import { throwawayDatabase, throwawayDirectory } from './helpers';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const tables = (Object.values(schema) as unknown[]).filter((value) =>
  is(value, SQLiteTable),
) as AnySQLiteTable[];

interface ColumnInfo {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

describe('the migrations', () => {
  test('a new database gets every table of the schema, and the checks and triggers', () => {
    const connection = throwawayDatabase();
    cleanups.push(() => connection.close());
    const rows = connection.sqlite
      .query<{ name: string; type: string }, []>(
        "select name, type from sqlite_master where name not like 'sqlite_%' and name not like '__drizzle%'",
      )
      .all();
    const names = (type: string) => rows.filter((r) => r.type === type).map((r) => r.name);
    expect(names('table').sort()).toEqual(tables.map((t) => getTableName(t)).sort());
    expect(names('trigger').sort()).toEqual(
      [
        'bans_never_deleted',
        'bans_only_marks',
        'moderation_log_never_deleted',
        'moderation_log_only_undone',
        'pack_entries_never_change',
        'pack_entries_never_deleted',
        'reports_never_deleted',
        'reports_only_handling_changes',
        'reports_reason_known',
        'packs_never_change',
        'packs_never_deleted',
        'tank_versions_never_change',
        'tank_versions_never_deleted',
        'tanks_never_deleted',
        'tanks_owner_fixed',
        'users_never_deleted',
      ].sort(),
    );
  });

  test('running them again changes nothing', () => {
    const connection = throwawayDatabase();
    cleanups.push(() => connection.close());
    const applied = () =>
      connection.sqlite.query('select count(*) as n from __drizzle_migrations').get();
    const before = applied();
    migrateDatabase(connection);
    expect(applied()).toEqual(before);
  });

  test('a file database keeps its rows across a restart that migrates again', () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const path = join(dir.path, 'soaptank.sqlite');
    const first = openDatabase(path);
    migrateDatabase(first);
    first.sqlite.run("insert into users (id, role, created_at) values ('u1', 'player', 1)");
    first.close();
    const second = openDatabase(path);
    cleanups.push(() => second.close());
    migrateDatabase(second);
    expect(second.sqlite.query('select id from users').all()).toEqual([{ id: 'u1' }]);
  });

  test('the journal lists exactly the migration files, in order, each later than the one before', () => {
    const folder = defaultMigrationsFolder();
    const journal = JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')) as {
      entries: { idx: number; tag: string; when: number; breakpoints: boolean }[];
    };
    const files = readdirSync(folder)
      .filter((file) => file.endsWith('.sql'))
      .map((file) => file.replace(/\.sql$/, ''))
      .sort();
    expect(journal.entries.map((e) => e.tag)).toEqual(files);
    journal.entries.forEach((entry, at) => {
      expect(entry.idx).toBe(at);
      expect(entry.tag.startsWith(String(at).padStart(4, '0') + '_')).toBe(true);
      expect(entry.breakpoints).toBe(true);
      if (at > 0) expect(entry.when).toBeGreaterThan(journal.entries[at - 1].when);
    });
  });

  test('a missing migrations folder stops the start', () => {
    const connection = openDatabase(':memory:');
    cleanups.push(() => connection.close());
    expect(() => migrateDatabase(connection, '/no/such/folder')).toThrow(/migrations folder/);
  });
});

describe('schema.ts against the migrated database', () => {
  for (const table of tables) {
    const { name, columns, indexes, primaryKeys } = getTableConfig(table);

    test(`${name}: the same columns, types, required flags and keys`, () => {
      const connection = throwawayDatabase();
      cleanups.push(() => connection.close());
      const info = connection.sqlite.query<ColumnInfo, []>(`pragma table_info('${name}')`).all();
      const key = (c: { name: string }) => c.name;
      expect(columns.map(key).sort()).toEqual(info.map(key).sort());
      for (const column of columns) {
        const actual = info.find((c) => c.name === column.name)!;
        expect(actual.type.toLowerCase()).toBe(column.getSQLType());
        expect(Boolean(actual.notnull)).toBe(column.notNull);
      }
      const keyColumns = new Set(
        columns
          .filter((c) => c.primary)
          .map(key)
          .concat(...primaryKeys.map((k) => k.columns.map(key))),
      );
      expect(new Set(info.filter((c) => c.pk > 0).map(key))).toEqual(keyColumns);
    });

    test(`${name}: the same indexes`, () => {
      const connection = throwawayDatabase();
      cleanups.push(() => connection.close());
      const actual = connection.sqlite
        .query<{ name: string; unique: number; origin: string }, []>(`pragma index_list('${name}')`)
        .all()
        .filter((i) => i.origin === 'c');
      expect(actual.map((i) => [i.name, Boolean(i.unique)]).sort()).toEqual(
        indexes.map((i) => [i.config.name, i.config.unique]).sort(),
      );
    });
  }
});
