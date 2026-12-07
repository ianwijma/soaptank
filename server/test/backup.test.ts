import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  BACKUP_NAME,
  backupDatabase,
  backupFileName,
  problemWithDatabaseFile,
  restoreDatabase,
} from '../src/backup';
import { openDatabase, type Connection } from '../src/db';
import { migrateDatabase } from '../src/migrate';
import { NOW, addTank, addUser, throwawayDirectory } from './helpers';

const ENTRY = join(import.meta.dir, '..', 'src', 'index.ts');

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

/** A real, migrated data file in a throwaway folder, with a user and a tank in it. */
function world() {
  const dir = throwawayDirectory();
  cleanups.push(dir.remove);
  const path = join(dir.path, 'data', 'soaptank.sqlite');
  const connection = openDatabase(path);
  cleanups.push(() => connection.close());
  migrateDatabase(connection);
  const userId = addUser(connection, { discordId: '1001', handle: 'Ada' });
  const tankId = addTank(connection, userId, { name: 'First' });
  return { dir, path, connection, userId, tankId, backups: join(dir.path, 'backups') };
}

const tables = (file: string) => {
  const db = new Database(file, { readonly: true });
  try {
    return {
      users: db.query('select * from users order by id').all(),
      tanks: db.query('select * from tanks order by id').all(),
      versions: db.query('select * from tank_versions order by tank_id, version').all(),
      migrations: db.query('select * from __drizzle_migrations order by id').all(),
    };
  } finally {
    db.close();
  }
};

describe('backupDatabase', () => {
  test('writes a checked copy with the same rows, readable by its owner alone', () => {
    const w = world();
    const result = backupDatabase(w.connection, w.backups, NOW);
    expect(result.file).toBe(join(w.backups, 'soaptank-20261207T000000Z.sqlite'));
    expect(result.file).toBe(join(w.backups, backupFileName(NOW)));
    expect(result.pruned).toEqual([]);
    expect(statSync(result.file).mode & 0o777).toBe(0o600);
    expect(problemWithDatabaseFile(result.file)).toBeNull();
    expect(tables(result.file)).toEqual(tables(w.path));
    // Nothing else is left in the folder: no half-made file.
    expect(readdirSync(w.backups)).toEqual(['soaptank-20261207T000000Z.sqlite']);
  });

  test('the running data file is not changed or locked by it', () => {
    const w = world();
    backupDatabase(w.connection, w.backups, NOW);
    addUser(w.connection, { discordId: '1002', handle: 'Bob' });
    expect(
      (w.connection.sqlite.query('select count(*) as n from users').get() as { n: number }).n,
    ).toBe(2);
  });

  test('a copy taken while another process is writing is whole: no half of a transaction', async () => {
    const w = world();
    w.connection.sqlite.run('create table pairs (n integer)');
    // A second process that writes two rows in each transaction, as fast as it can.
    const writer = Bun.spawn(
      [
        'bun',
        '-e',
        `
        import { Database } from 'bun:sqlite';
        const db = new Database(process.env.FILE);
        db.run('PRAGMA busy_timeout = 5000');
        const insert = db.prepare('insert into pairs values (?)');
        const pair = db.transaction(() => { insert.run(1); insert.run(2); });
        while (true) pair();
        `,
      ],
      { env: { ...process.env, FILE: w.path }, stdout: 'ignore', stderr: 'ignore' },
    );
    cleanups.push(() => writer.kill());
    const count = () =>
      (w.connection.sqlite.query('select count(*) as n from pairs').get() as { n: number }).n;
    for (let tries = 0; count() === 0 && tries < 200; tries++) await Bun.sleep(25);
    expect(count()).toBeGreaterThan(0);
    const sizes: number[] = [];
    for (let at = 0; at < 6; at++) {
      const { file } = backupDatabase(w.connection, w.backups, NOW + at * 1000, 100);
      expect(problemWithDatabaseFile(file)).toBeNull();
      const copy = new Database(file, { readonly: true });
      const n = (copy.query('select count(*) as n from pairs').get() as { n: number }).n;
      copy.close();
      expect(n % 2).toBe(0);
      sizes.push(n);
      await Bun.sleep(30);
    }
    // The writer really went on while the copies were taken.
    expect(sizes[sizes.length - 1]!).toBeGreaterThan(sizes[0]!);
    writer.kill();
  }, 30000);

  test('keeps the newest backups and removes only older files of its own name', () => {
    const w = world();
    for (let at = 0; at < 5; at++) backupDatabase(w.connection, w.backups, NOW + at * 1000, 3);
    writeFileSync(join(w.backups, 'notes.txt'), 'mine');
    writeFileSync(join(w.backups, 'soaptank-by-hand.sqlite'), 'mine');
    const last = backupDatabase(w.connection, w.backups, NOW + 5000, 3);
    expect(last.pruned).toEqual(['soaptank-20261207T000002Z.sqlite']);
    expect(readdirSync(w.backups).sort()).toEqual([
      'notes.txt',
      'soaptank-20261207T000003Z.sqlite',
      'soaptank-20261207T000004Z.sqlite',
      'soaptank-20261207T000005Z.sqlite',
      'soaptank-by-hand.sqlite',
    ]);
  });

  test('refuses a name that is taken, and a folder that keeps nothing', () => {
    const w = world();
    backupDatabase(w.connection, w.backups, NOW);
    expect(() => backupDatabase(w.connection, w.backups, NOW)).toThrow(/already exists/);
    expect(() => backupDatabase(w.connection, w.backups, NOW + 1000, 0)).toThrow(/at least one/);
    expect(readdirSync(w.backups)).toEqual(['soaptank-20261207T000000Z.sqlite']);
  });

  test('the file name pattern is the one pruning uses', () => {
    expect(BACKUP_NAME.test(backupFileName(NOW))).toBe(true);
    expect(BACKUP_NAME.test('soaptank.sqlite')).toBe(false);
  });
});

describe('restoreDatabase', () => {
  test('a backup restored into a new place is the same database, and the server can start from it', () => {
    const w = world();
    const { file } = backupDatabase(w.connection, w.backups, NOW);
    // The original is lost: restore into a brand new path.
    const target = join(w.dir.path, 'restored', 'soaptank.sqlite');
    const result = restoreDatabase(file, target, NOW + 1000);
    expect(result).toEqual({ restored: target, keptAside: null });
    expect(tables(target)).toEqual(tables(w.path));
    expect(statSync(target).mode & 0o777).toBe(0o600);
    // It opens as the program opens it, is up to date, and takes writes.
    const restored: Connection = openDatabase(target);
    cleanups.push(() => restored.close());
    migrateDatabase(restored);
    expect(
      (
        restored.sqlite.query("select handle from users where discord_id = '1001'").get() as {
          handle: string;
        }
      ).handle,
    ).toBe('Ada');
    addUser(restored, { discordId: '1002' });
    expect(problemWithDatabaseFile(target)).toBeNull();
  });

  test('over an existing data file: the old one is kept aside, not deleted', () => {
    const w = world();
    const { file } = backupDatabase(w.connection, w.backups, NOW);
    addUser(w.connection, { discordId: '1002', handle: 'After the backup' });
    // The data file as a stopped server leaves it: one closed file (a copy of a later backup).
    const later = backupDatabase(w.connection, w.backups, NOW + 2000, 100).file;
    const stopped = join(w.dir.path, 'stopped', 'soaptank.sqlite');
    mkdirSync(join(w.dir.path, 'stopped'));
    copyFileSync(later, stopped);
    const result = restoreDatabase(file, stopped, NOW + 1000);
    expect(result.keptAside).toBe(`${stopped}.before-restore-20261207T000001Z`);
    const aside = new Database(result.keptAside!, { readonly: true });
    expect((aside.query('select count(*) as n from users').get() as { n: number }).n).toBe(2);
    aside.close();
    const back = new Database(stopped, { readonly: true });
    expect((back.query('select count(*) as n from users').get() as { n: number }).n).toBe(1);
    back.close();
  });

  test('refuses while a write-ahead log is beside the file (a server is running or crashed)', () => {
    const w = world();
    const { file } = backupDatabase(w.connection, w.backups, NOW);
    // The connection of `world` is open: its log is there.
    expect(existsSync(`${w.path}-wal`) || existsSync(`${w.path}-shm`)).toBe(true);
    const before = tables(w.path);
    expect(() => restoreDatabase(file, w.path, NOW + 1000)).toThrow(/stop it/i);
    expect(tables(w.path)).toEqual(before);
  });

  test('refuses a backup that is damaged, not a SQLite file, or not ours; touches nothing', () => {
    const w = world();
    const target = join(w.dir.path, 'restored.sqlite');
    const garbage = join(w.dir.path, 'garbage.sqlite');
    writeFileSync(garbage, 'this is not a database'.repeat(100));
    expect(() => restoreDatabase(garbage, target, NOW)).toThrow();
    const foreign = join(w.dir.path, 'foreign.sqlite');
    const other = new Database(foreign, { create: true });
    other.run('create table t (n integer)');
    other.close();
    expect(() => restoreDatabase(foreign, target, NOW)).toThrow(/not a Soap Tank database/);
    expect(() => restoreDatabase(join(w.dir.path, 'missing.sqlite'), target, NOW)).toThrow(
      /does not exist/,
    );
    expect(existsSync(target)).toBe(false);
    expect(existsSync(`${target}.restoring`)).toBe(false);
  });

  test('refuses a backup of a newer version of the program', () => {
    const w = world();
    const { file } = backupDatabase(w.connection, w.backups, NOW);
    const newer = new Database(file);
    newer.run("insert into __drizzle_migrations (hash, created_at) values ('from-the-future', 1)");
    newer.close();
    const target = join(w.dir.path, 'restored.sqlite');
    expect(() => restoreDatabase(file, target, NOW)).toThrow(/more migrations/);
    expect(existsSync(target)).toBe(false);
  });
});

describe('the commands of the program', () => {
  async function run(args: string[], env: Record<string, string>) {
    const child = Bun.spawn(['bun', ENTRY, ...args], {
      env: { ...process.env, ...env },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, out, err] = [
      await child.exited,
      await new Response(child.stdout).text(),
      await new Response(child.stderr).text(),
    ];
    return { code, out, err };
  }

  test('backup, then the data file is lost, then restore: one command each, one line of JSON', async () => {
    const w = world();
    w.connection.close();
    const env = { DATABASE_PATH: w.path, SOAPTANK_BACKUP_DIR: w.backups };
    const made = await run(['backup'], env);
    expect(made.code).toBe(0);
    const { file } = JSON.parse(made.out) as { file: string };
    expect(file.startsWith(w.backups)).toBe(true);
    expect(problemWithDatabaseFile(file)).toBeNull();

    // The same, with the folder as the argument.
    const argument = await run(['backup', join(w.dir.path, 'elsewhere')], {
      DATABASE_PATH: w.path,
    });
    expect(argument.code).toBe(0);

    // Lose the data file, then bring it back.
    const original = tables(w.path);
    for (const name of readdirSync(join(w.dir.path, 'data')))
      rmSync(join(w.dir.path, 'data', name), { force: true });
    const restored = await run(['restore', file], { DATABASE_PATH: w.path });
    expect(restored.code).toBe(0);
    expect(JSON.parse(restored.out)).toMatchObject({ restored: w.path, keptAside: null });
    expect(tables(w.path)).toEqual(original);
  }, 30000);

  test('a backup without a folder, or of a data file that is not there, fails and creates nothing', async () => {
    const w = world();
    w.connection.close();
    const noFolder = await run(['backup'], { DATABASE_PATH: w.path, SOAPTANK_BACKUP_DIR: '' });
    expect(noFolder.code).toBe(1);
    expect(noFolder.err).toMatch(/SOAPTANK_BACKUP_DIR/);
    const missing = join(w.dir.path, 'nothing', 'soaptank.sqlite');
    const result = await run(['backup', w.backups], { DATABASE_PATH: missing });
    expect(result.code).toBe(1);
    expect(result.err).toMatch(/no data file/i);
    expect(existsSync(join(w.dir.path, 'nothing'))).toBe(false);
    const badKeep = await run(['backup', w.backups], {
      DATABASE_PATH: w.path,
      SOAPTANK_BACKUP_KEEP: '0',
    });
    expect(badKeep.code).toBe(1);
    expect(badKeep.err).toMatch(/SOAPTANK_BACKUP_KEEP/);
  }, 30000);
});
