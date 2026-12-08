import { afterEach, describe, expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, type Connection } from '../src/db';
import { newId } from '../src/ids';
import { defaultMigrationsFolder, migrateDatabase } from '../src/migrate';
import { NOW, addTank, addUser, throwawayDatabase, throwawayDirectory } from './helpers';

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});
function database() {
  const connection = throwawayDatabase();
  open.push(connection);
  return connection;
}
function refused(connection: Connection, sql: string, ...params: (string | number | null)[]) {
  try {
    connection.sqlite.run(sql, params);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`The database accepted: ${sql}`);
}

describe('what a soft-deleted account keeps (BE5 migration)', () => {
  test('a deleted account keeps its Discord id and old handle only in the kept columns', () => {
    const c = database();
    const id = addUser(c, { handle: 'Ada', discordId: 'd1' });
    // The live columns still must be empty once deleted: the first rule of BE3 stands.
    expect(refused(c, 'update users set deleted_at = 5 where id = ?', id)).toMatch(
      /users_deleted_keeps_no_personal_data/,
    );
    c.sqlite.run(
      "update users set deleted_at = 5, handle = null, discord_id = null, kept_discord_id = 'd1', kept_handle = 'scrambled' where id = ?",
      [id],
    );
    // The handle is free at once, and so is the Discord id as a live id.
    addUser(c, { handle: 'ada' });
    expect(refused(c, 'delete from users where id = ?', id)).toMatch(/never deleted/);
  });

  test('the kept columns exist only on a deleted account', () => {
    const c = database();
    const id = addUser(c, { handle: 'Ada', discordId: 'd1' });
    expect(refused(c, "update users set kept_discord_id = 'd1' where id = ?", id)).toMatch(/CHECK/);
    expect(refused(c, "update users set kept_handle = 'x' where id = ?", id)).toMatch(/CHECK/);
    expect(refused(c, 'update users set erased_at = 9 where id = ?', id)).toMatch(/CHECK/);
  });

  test('an erased account has neither kept column, and two accounts never keep one Discord id', () => {
    const c = database();
    const a = addUser(c, { discordId: 'd1' });
    const b = addUser(c, { discordId: 'd2' });
    c.sqlite.run(
      "update users set deleted_at = 5, discord_id = null, kept_discord_id = 'd1' where id = ?",
      [a],
    );
    expect(
      refused(
        c,
        "update users set deleted_at = 5, discord_id = null, kept_discord_id = 'd1' where id = ?",
        b,
      ),
    ).toMatch(/UNIQUE/);
    expect(refused(c, 'update users set erased_at = 9 where id = ?', a)).toMatch(/CHECK/);
    // Each kept column alone is enough to refuse the erased mark.
    c.sqlite.run("update users set kept_discord_id = null, kept_handle = 'x' where id = ?", [a]);
    expect(refused(c, 'update users set erased_at = 9 where id = ?', a)).toMatch(/CHECK/);
    c.sqlite.run(
      'update users set kept_discord_id = null, kept_handle = null, erased_at = 9 where id = ?',
      [a],
    );
  });

  test('one account per Discord id, whether it is the live id or the kept one', () => {
    const c = database();
    const ada = addUser(c, { discordId: '100' });
    c.sqlite.run(
      "update users set deleted_at = 5, discord_id = null, kept_discord_id = '100' where id = ?",
      [ada],
    );
    // A new account with the id of a soft-deleted one is refused: a login returns to the old one.
    expect(() => addUser(c, { discordId: '100' })).toThrow(/UNIQUE/);
    // The other way round: a kept id that a live account already has.
    addUser(c, { discordId: '200' });
    const other = addUser(c);
    expect(
      refused(c, "update users set deleted_at = 5, kept_discord_id = '200' where id = ?", other),
    ).toMatch(/UNIQUE/);
    // Accounts with no Discord id at all (erased shells) do not collide with each other.
    addUser(c);
    addUser(c);
  });
});

describe('sessions and logins under way', () => {
  test('a session needs an account, a flag and an end after its start', () => {
    const c = database();
    const user = addUser(c);
    const insert = (values: string) =>
      `insert into sessions (id_hash, user_id, created_at, last_seen_at, expires_at, two_step) values ${values}`;
    c.sqlite.run(insert(`('h1', '${user}', 1, 1, 2, 0)`));
    expect(refused(c, insert(`('h2', 'nobody', 1, 1, 2, 0)`))).toMatch(/FOREIGN KEY/);
    expect(refused(c, insert(`('h3', '${user}', 1, 1, 2, 2)`))).toMatch(/two_step_is_flag/);
    expect(refused(c, insert(`('h4', '${user}', 5, 5, 5, 0)`))).toMatch(/expires_after_login/);
    expect(refused(c, insert(`('h1', '${user}', 1, 1, 2, 0)`))).toMatch(/UNIQUE|PRIMARY/);
  });

  test('a login state ends after it starts, and is one row per state', () => {
    const c = database();
    const insert = (values: string) =>
      `insert into login_states (state_hash, return_path, code_verifier, created_at, expires_at) values ${values}`;
    c.sqlite.run(insert(`('s1', '/', 'v', 1, 2)`));
    expect(refused(c, insert(`('s2', '/', 'v', 3, 3)`))).toMatch(/expires_after_start/);
    expect(refused(c, insert(`('s1', '/', 'v', 1, 2)`))).toMatch(/UNIQUE|PRIMARY/);
  });
});

describe('a pack’s credit can be put back', () => {
  function packWithEntry(c: Connection, owner: string, handle: string | null) {
    const tank = addTank(c, owner);
    const packId = newId();
    c.sqlite.run("insert into packs values (?, 'weekly-top', ?, 3, ?)", [packId, packId, NOW]);
    c.sqlite.run("insert into pack_entries values (?, 1, 1, ?, 1, 'A', ?, 'c')", [
      packId,
      tank,
      handle,
    ]);
    return packId;
  }

  test('the handle can be emptied, and put back only as the publisher’s own', () => {
    const c = database();
    const owner = addUser(c, { handle: 'Ada' });
    const packId = packWithEntry(c, owner, 'Ada');
    c.sqlite.run('update pack_entries set publisher_handle = null where pack_id = ?', [packId]);
    expect(
      refused(c, "update pack_entries set publisher_handle = 'Eve' where pack_id = ?", packId),
    ).toMatch(/own copy/);
    c.sqlite.run("update pack_entries set publisher_handle = 'Ada' where pack_id = ?", [packId]);
    expect(c.sqlite.query('select publisher_handle from pack_entries').get()).toEqual({
      publisher_handle: 'Ada',
    });
  });

  test('the owner’s own handle only: not in another letter case, not when the owner has none', () => {
    const c = database();
    const owner = addUser(c, { handle: 'Ada' });
    const packId = packWithEntry(c, owner, null);
    expect(
      refused(c, "update pack_entries set publisher_handle = 'ada' where pack_id = ?", packId),
    ).toMatch(/own copy/);
    const gone = addUser(c);
    const otherPack = packWithEntry(c, gone, null);
    expect(
      refused(c, "update pack_entries set publisher_handle = 'Eve' where pack_id = ?", otherPack),
    ).toMatch(/own copy/);
  });

  test('a person who came back under a new name gets the new name on the copy', () => {
    const c = database();
    const owner = addUser(c, { handle: 'Ada' });
    const packId = packWithEntry(c, owner, null);
    c.sqlite.run("update users set handle = 'Ada2' where id = ?", [owner]);
    c.sqlite.run("update pack_entries set publisher_handle = 'Ada2' where pack_id = ?", [packId]);
    expect(
      refused(c, "update pack_entries set publisher_handle = 'Ada' where pack_id = ?", packId),
    ).toMatch(/own copy/);
  });

  test('nothing else in an entry can change, and an unchanged handle is not a change', () => {
    const c = database();
    const owner = addUser(c, { handle: 'Ada' });
    const packId = packWithEntry(c, owner, 'Ada');
    expect(refused(c, "update pack_entries set name = 'B' where pack_id = ?", packId)).toMatch(
      /own copy/,
    );
    c.sqlite.run("update users set handle = 'Other' where id = ?", [owner]);
    c.sqlite.run("update pack_entries set publisher_handle = 'Ada' where pack_id = ?", [packId]);
  });
});

describe('a database from before this migration', () => {
  test('keeps its rows, and the new columns start empty', () => {
    const connection = openDatabase(':memory:');
    open.push(connection);
    // A folder with only the first migration (the real file, a journal cut to its one entry), the
    // database as it was before this change, with a row in it; then the real folder on top.
    const dir = throwawayDirectory();
    try {
      const real = defaultMigrationsFolder();
      mkdirSync(join(dir.path, 'meta'));
      copyFileSync(
        join(real, '0000_community_data.sql'),
        join(dir.path, '0000_community_data.sql'),
      );
      const journal = JSON.parse(readFileSync(join(real, 'meta', '_journal.json'), 'utf8'));
      journal.entries = journal.entries.slice(0, 1);
      writeFileSync(join(dir.path, 'meta', '_journal.json'), JSON.stringify(journal));
      migrateDatabase(connection, dir.path);
    } finally {
      dir.remove();
    }
    connection.sqlite.run(
      "insert into users (id, discord_id, handle, role, created_at) values ('u1', 'd1', 'Ada', 'moderator', 1)",
    );
    migrateDatabase(connection);
    expect(
      connection.sqlite
        .query(
          'select kept_discord_id, kept_handle, erased_at, ban_discord_id, role from users where id = ?',
        )
        .get('u1'),
    ).toEqual({
      kept_discord_id: null,
      kept_handle: null,
      erased_at: null,
      ban_discord_id: null,
      role: 'moderator',
    });
  });

  test('migration 0011 drops the keyed ban hash, keeps every ban and starts the new column empty', () => {
    const connection = openDatabase(':memory:');
    open.push(connection);
    // The database as it was before 0011: the real folder with the journal cut to 0000 to 0010.
    const dir = throwawayDirectory();
    try {
      const real = defaultMigrationsFolder();
      mkdirSync(join(dir.path, 'meta'));
      const journal = JSON.parse(readFileSync(join(real, 'meta', '_journal.json'), 'utf8'));
      journal.entries = journal.entries.filter((e: { idx: number }) => e.idx <= 10);
      for (const entry of journal.entries as { tag: string }[])
        copyFileSync(join(real, `${entry.tag}.sql`), join(dir.path, `${entry.tag}.sql`));
      writeFileSync(join(dir.path, 'meta', '_journal.json'), JSON.stringify(journal));
      migrateDatabase(connection, dir.path);
    } finally {
      dir.remove();
    }
    connection.sqlite.run(
      "insert into users (id, created_at, deleted_at, erased_at, banned_at, ban_hash) values ('shell', 1, 2, 3, 2, 'abcdef')",
    );
    migrateDatabase(connection);
    const columns = connection.sqlite
      .query("select name from pragma_table_info('users')")
      .all() as {
      name: string;
    }[];
    expect(columns.map((c) => c.name)).toContain('ban_discord_id');
    expect(columns.map((c) => c.name)).not.toContain('ban_hash');
    expect(
      connection.sqlite
        .query('select banned_at, ban_discord_id from users where id = ?')
        .get('shell'),
    ).toEqual({ banned_at: 2, ban_discord_id: null });
  });

  test('migration 0012 empties the scrambled old usernames, which cannot be opened without the dropped key', () => {
    const connection = openDatabase(':memory:');
    open.push(connection);
    const dir = throwawayDirectory();
    try {
      const real = defaultMigrationsFolder();
      mkdirSync(join(dir.path, 'meta'));
      const journal = JSON.parse(readFileSync(join(real, 'meta', '_journal.json'), 'utf8'));
      journal.entries = journal.entries.filter((e: { idx: number }) => e.idx <= 11);
      for (const entry of journal.entries as { tag: string }[])
        copyFileSync(join(real, `${entry.tag}.sql`), join(dir.path, `${entry.tag}.sql`));
      writeFileSync(join(dir.path, 'meta', '_journal.json'), JSON.stringify(journal));
      migrateDatabase(connection, dir.path);
    } finally {
      dir.remove();
    }
    connection.sqlite.run(
      "insert into users (id, created_at, deleted_at, kept_discord_id, kept_handle) values ('gone', 1, 2, 'd9', 'v1.scrambledtext')",
    );
    migrateDatabase(connection);
    expect(
      connection.sqlite
        .query('select kept_discord_id, kept_handle from users where id = ?')
        .get('gone'),
    ).toEqual({ kept_discord_id: 'd9', kept_handle: null });
  });
});
