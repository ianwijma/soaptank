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
});
