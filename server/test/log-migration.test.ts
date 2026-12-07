import { afterEach, describe, expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase } from '../src/db';
import { defaultMigrationsFolder, migrateDatabase } from '../src/migrate';
import { throwawayDirectory } from './helpers';

/**
 * Migration 0004 makes the moderation log table again, to widen the check on its kinds. A database
 * that already has log rows must keep every one, with its id and its undone mark, and the rules of
 * the table (never erased, only one undone mark) must still hold.
 */

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** A copy of the migrations folder that stops after `count` migrations. */
function foldersUpTo(count: number, into: string): string {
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

describe('migration 0006 (account_erased)', () => {
  test('log rows, ids and undone marks survive; the new kind works; the rules and indexes hold', () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const connection = openDatabase(join(dir.path, 'soaptank.sqlite'));
    cleanups.push(() => connection.close());
    migrateDatabase(connection, foldersUpTo(6, join(dir.path, 'old-migrations')));
    const { sqlite } = connection;
    sqlite.run("insert into users (id, created_at) values ('mod', 1), ('owner', 1)");
    sqlite.run(
      "insert into moderation_log (actor_id, action, target_type, target_id, note, created_at, undone_at, undone_by) values ('mod', 'user_banned', 'user', 'owner', 'why', 10, 20, 'owner'), ('mod', 'ban_removed', 'user', 'owner', null, 11, null, null)",
    );
    const before = sqlite.query('select * from moderation_log order by id').all();

    migrateDatabase(connection);

    expect(sqlite.query('select * from moderation_log order by id').all()).toEqual(before);
    sqlite.run(
      "insert into moderation_log (actor_id, action, target_type, target_id, created_at) values ('owner', 'account_erased', 'user', 'mod', 30)",
    );
    expect(sqlite.query('select id from moderation_log order by id').all()).toEqual([
      { id: 1 },
      { id: 2 },
      { id: 3 },
    ]);
    const refused = (statement: string) => {
      try {
        sqlite.run(statement);
      } catch (error) {
        return String(error);
      }
      return 'allowed';
    };
    expect(
      refused(
        "insert into moderation_log (actor_id, action, target_type, target_id, created_at) values ('owner', 'made_up', 'user', 'mod', 32)",
      ),
    ).toMatch(/CHECK/);
    expect(refused('delete from moderation_log')).toMatch(/never erased/);
    expect(refused("update moderation_log set note = 'changed' where id = 2")).toMatch(
      /only ever gets/,
    );
    expect(
      sqlite
        .query<{ name: string }, []>(
          "select name from sqlite_master where type = 'index' and tbl_name = 'moderation_log' order by name",
        )
        .all()
        .map((i) => i.name),
    ).toEqual(['moderation_log_actor_idx', 'moderation_log_target_idx']);
  });
});

describe('migration 0004 (log kinds)', () => {
  test('log rows, their ids and undone marks survive; the new kinds work; the rules hold', () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const connection = openDatabase(join(dir.path, 'soaptank.sqlite'));
    cleanups.push(() => connection.close());

    // The database as it was before this migration, with a log that has history in it.
    migrateDatabase(connection, foldersUpTo(4, join(dir.path, 'old-migrations')));
    const { sqlite } = connection;
    sqlite.run("insert into users (id, created_at) values ('mod', 1), ('owner', 1), ('maker', 1)");
    // A tank and its first version go in together (the tank's latest version is checked at the end).
    sqlite.run('begin');
    sqlite.run(
      "insert into tanks (id, owner_id, name, latest_version, created_at, updated_at) values ('t1', 'maker', 'T', 1, 1, 1)",
    );
    sqlite.run(
      "insert into tank_versions (tank_id, version, code, usable_as_enemy, usable_by_player, published_at, tier, stats, stats_version) values ('t1', 1, 'c', 1, 0, 1, 1, '{}', 1)",
    );
    sqlite.run('commit');
    sqlite.run(
      "insert into reports (id, tank_id, reporter_id, reason, created_at) values ('r1', 't1', 'maker', 'spam_or_copy', 1)",
    );
    sqlite.run(
      "insert into moderation_log (actor_id, action, target_type, target_id, report_id, note, created_at, undone_at, undone_by) values ('mod', 'tank_removed', 'tank', 't1', null, 'why', 10, 20, 'owner'), ('mod', 'report_confirmed', 'report', 'r1', 'r1', null, 10, null, null)",
    );
    const before = sqlite.query('select * from moderation_log order by id').all();

    migrateDatabase(connection);

    expect(sqlite.query('select * from moderation_log order by id').all()).toEqual(before);
    // The next id goes on from the last one.
    sqlite.run(
      "insert into moderation_log (actor_id, action, target_type, target_id, created_at) values ('owner', 'sessions_ended', 'user', 'mod', 30)",
    );
    expect(sqlite.query('select id from moderation_log order by id').all()).toEqual([
      { id: 1 },
      { id: 2 },
      { id: 3 },
    ]);
    // Every new kind is accepted, and one that is not on the list is not.
    for (const kind of [
      'period_undone',
      'user_report_blocked',
      'user_report_unblocked',
      'ban_removed',
      'account_erased',
    ])
      sqlite.run(
        `insert into moderation_log (actor_id, action, target_type, target_id, created_at) values ('owner', '${kind}', 'user', 'mod', 31)`,
      );
    const refused = (statement: string) => {
      try {
        sqlite.run(statement);
      } catch (error) {
        return String(error);
      }
      return 'allowed';
    };
    expect(
      refused(
        "insert into moderation_log (actor_id, action, target_type, target_id, created_at) values ('owner', 'made_up', 'user', 'mod', 32)",
      ),
    ).toMatch(/CHECK/);
    // The rules of the table are as before.
    expect(refused('delete from moderation_log')).toMatch(/never erased/);
    expect(refused("update moderation_log set note = 'changed' where id = 2")).toMatch(
      /only ever gets/,
    );
    expect(
      refused("update moderation_log set undone_at = 40, undone_by = 'owner' where id = 1"),
    ).toMatch(/only ever gets/);
    expect(
      refused("update moderation_log set undone_at = 40, undone_by = 'owner' where id = 2"),
    ).toBe('allowed');
    // Its indexes are back.
    const indexes = sqlite
      .query<{ name: string }, []>(
        "select name from sqlite_master where type = 'index' and tbl_name = 'moderation_log'",
      )
      .all()
      .map((i) => i.name)
      .sort();
    expect(indexes).toEqual(['moderation_log_actor_idx', 'moderation_log_target_idx']);
  });
});

describe('migration 0008 (setting_changed)', () => {
  test('log rows, ids and undone marks survive; the new kind and target work; the rules hold', () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const connection = openDatabase(join(dir.path, 'soaptank.sqlite'));
    cleanups.push(() => connection.close());
    migrateDatabase(connection, foldersUpTo(8, join(dir.path, 'old-migrations')));
    const { sqlite } = connection;
    sqlite.run("insert into users (id, created_at) values ('mod', 1), ('owner', 1)");
    sqlite.run(
      "insert into moderation_log (actor_id, action, target_type, target_id, note, created_at, undone_at, undone_by) values ('mod', 'user_banned', 'user', 'owner', 'why', 10, 20, 'owner'), ('owner', 'account_erased', 'user', 'mod', null, 11, null, null)",
    );
    const before = sqlite.query('select * from moderation_log order by id').all();

    migrateDatabase(connection);

    expect(sqlite.query('select * from moderation_log order by id').all()).toEqual(before);
    sqlite.run(
      "insert into moderation_log (actor_id, action, target_type, target_id, note, created_at) values ('owner', 'setting_changed', 'setting', 'publishes-per-day', 'from 10 to 20', 30)",
    );
    expect(sqlite.query('select id from moderation_log order by id').all()).toEqual([
      { id: 1 },
      { id: 2 },
      { id: 3 },
    ]);
    const refused = (statement: string) => {
      try {
        sqlite.run(statement);
      } catch (error) {
        return String(error);
      }
      return 'allowed';
    };
    // The new target is only for the new kind of thing; an unknown target is still refused.
    expect(
      refused(
        "insert into moderation_log (actor_id, action, target_type, target_id, created_at) values ('owner', 'setting_changed', 'planet', 'x', 31)",
      ),
    ).toMatch(/CHECK/);
    expect(
      refused(
        "insert into moderation_log (actor_id, action, target_type, target_id, created_at) values ('owner', 'made_up', 'setting', 'x', 32)",
      ),
    ).toMatch(/CHECK/);
    expect(refused('delete from moderation_log')).toMatch(/never erased/);
    expect(refused("update moderation_log set note = 'changed' where id = 2")).toMatch(
      /only ever gets/,
    );
    expect(
      refused("update moderation_log set undone_at = 40, undone_by = 'owner' where id = 2"),
    ).toBe('allowed');
    const indexes = sqlite
      .query<{ name: string }, []>(
        "select name from sqlite_master where type = 'index' and tbl_name = 'moderation_log'",
      )
      .all()
      .map((i) => i.name)
      .sort();
    expect(indexes).toEqual(['moderation_log_actor_idx', 'moderation_log_target_idx']);
  });
});
