import { describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { join } from 'node:path';
import { openDatabase, writeTransaction } from '../src/db';
import { throwawayDirectory } from './helpers';

describe('writeTransaction', () => {
  test('takes the write lock when it starts, before it has written anything', () => {
    const dir = throwawayDirectory();
    const path = join(dir.path, 'soaptank.sqlite');
    const a = openDatabase(path);
    const b = openDatabase(path);
    try {
      a.sqlite.run('create table t (n integer)');
      b.sqlite.run('PRAGMA busy_timeout = 0');
      let otherWriteRefused = false;
      writeTransaction(a, (tx) => {
        // Only a read so far. A plain transaction would not yet hold the lock here.
        tx.get(sql`select count(*) from t`);
        try {
          b.sqlite.run('insert into t values (1)');
        } catch (error) {
          otherWriteRefused = /locked|busy/i.test(String(error));
        }
      });
      expect(otherWriteRefused).toBe(true);
      // Once it is done the other connection writes freely.
      b.sqlite.run('insert into t values (1)');
    } finally {
      a.close();
      b.close();
      dir.remove();
    }
  });

  test('a plain transaction that read first is refused when another process wrote in between', () => {
    // The failure `writeTransaction` exists for: it is the reason no write path may use `.transaction(`.
    const dir = throwawayDirectory();
    const path = join(dir.path, 'soaptank.sqlite');
    const a = openDatabase(path);
    const b = openDatabase(path);
    try {
      a.sqlite.run('create table t (n integer)');
      let refusal = '';
      try {
        a.db.transaction((tx) => {
          tx.get(sql`select count(*) from t`);
          b.sqlite.run('insert into t values (1)');
          tx.run(sql`insert into t values (2)`);
        });
      } catch (error) {
        // Drizzle wraps SQLite's own message as the cause.
        refusal = String((error as Error).cause ?? error);
      }
      expect(refusal).toMatch(/locked|busy/i);
    } finally {
      a.close();
      b.close();
      dir.remove();
    }
  });

  test('no write path of the backend opens a plain (deferred) transaction', async () => {
    // Every write path must take the write lock when it starts (`writeTransaction`, `db.ts`): a job
    // is a second process on the same file. A new `.transaction(` anywhere else fails here.
    const source = join(import.meta.dir, '../src');
    const offenders: string[] = [];
    for await (const file of new Bun.Glob('**/*.ts').scan({ cwd: source })) {
      if (file === 'db.ts') continue;
      if (/\.transaction\(/.test(await Bun.file(join(source, file)).text())) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
