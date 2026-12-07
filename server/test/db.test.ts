import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { databaseAnswers, openDatabase } from '../src/db';
import { throwawayDirectory } from './helpers';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('openDatabase', () => {
  test('creates the file, and the folder above it, and keeps a write across a reopen', () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const path = join(dir.path, 'nested', 'soaptank.sqlite');
    const first = openDatabase(path);
    first.sqlite.run('create table t (n integer)');
    first.sqlite.run('insert into t values (7)');
    first.close();
    expect(existsSync(path)).toBe(true);
    const second = openDatabase(path);
    cleanups.push(() => second.close());
    expect(second.sqlite.query('select n from t').get()).toEqual({ n: 7 });
  });

  test('a file database runs in WAL mode, so a copy taken while it is in use is safe', () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const connection = openDatabase(join(dir.path, 'a.sqlite'));
    cleanups.push(() => connection.close());
    expect(connection.sqlite.query('pragma journal_mode').get()).toEqual({ journal_mode: 'wal' });
  });

  test('foreign keys are enforced', () => {
    const connection = openDatabase(':memory:');
    cleanups.push(() => connection.close());
    expect(connection.sqlite.query('pragma foreign_keys').get()).toEqual({ foreign_keys: 1 });
  });

  test('two memory databases do not share anything', () => {
    const [a, b] = [openDatabase(':memory:'), openDatabase(':memory:')];
    cleanups.push(
      () => a.close(),
      () => b.close(),
    );
    a.sqlite.run('create table only_in_a (n integer)');
    expect(() => b.sqlite.query('select * from only_in_a').all()).toThrow();
  });
});

describe('databaseAnswers', () => {
  test('is true while open and false once closed', () => {
    const connection = openDatabase(':memory:');
    expect(databaseAnswers(connection)).toBe(true);
    connection.close();
    expect(databaseAnswers(connection)).toBe(false);
  });
});
