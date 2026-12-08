import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { loginAccount, softDeleteAccount } from '../src/accounts';
import { createApp } from '../src/app';
import { deriveKeys } from '../src/crypto';
import { openDatabase, type Connection } from '../src/db';
import { backfillHandleKeys, foldHandle } from '../src/handle-key';
import { migrateDatabase } from '../src/migrate';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { users } from '../src/schema';
import { startSession } from '../src/sessions';
import { join } from 'node:path';
import {
  NOW,
  TEST_AUTH,
  addUser,
  migrationsUpTo,
  throwawayDatabase,
  throwawayDirectory,
} from './helpers';

/**
 * Handle uniqueness folds case outside ASCII too (UNCONFIRMED reading of decision 121; the
 * maintainer has not confirmed what "the same" means): "Éric" and "éric" are one handle.
 */

const GAME = TEST_AUTH.gameOrigin;
const keys = deriveKeys(TEST_AUTH.secret);
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

const code = encodeBuildCode({
  enemy: true,
  player: true,
  parts: [
    { type: 1003, x: 0, y: 0, rotation: 0, scale: 10000, twin: -1 },
    { type: 2001, x: 500, y: 0, rotation: 0, scale: 10000, twin: -1 },
  ],
});

function world() {
  const connection = throwawayDatabase();
  cleanups.push(() => connection.close());
  const app = createApp(connection, { now: () => NOW, auth: TEST_AUTH });
  const login = () => {
    const userId = addUser(connection);
    const { id } = startSession(connection, userId, true, NOW);
    return { userId, cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` };
  };
  const send = (method: string, path: string, as: { cookie: string }, body: unknown) =>
    app.request(path, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: GAME, Cookie: as.cookie },
      body: JSON.stringify(body),
    });
  const publish = (as: { cookie: string }, handle: string) =>
    send('POST', '/me/tanks', as, { name: 'T', code, handle });
  const row = (id: string) => connection.db.select().from(users).where(eq(users.id, id)).get()!;
  return { connection, login, send, publish, row };
}

describe('foldHandle', () => {
  test('the same handle in another case is one, in any script', () => {
    for (const [a, b] of [
      ['Éric', 'éric'],
      ['ÉRIC', 'éric'],
      ['Ada', 'ADA'],
      ['Straße', 'STRASSE'],
      ['Ωmega', 'ωmega'],
      ['ΣΟΦΟΣ', 'σοφος'],
      ['Привет', 'ПРИВЕТ'],
      ['Ｂｏｂ', 'bob'],
    ] as const)
      expect(foldHandle(a), `${a} and ${b}`).toBe(foldHandle(b));
  });

  test('different handles stay different', () => {
    for (const [a, b] of [
      ['Eric', 'Éric'],
      ['Ann', 'Anna'],
      ['Bob', 'Bob 2'],
      ['a_b', 'a-b'],
    ] as const)
      expect(foldHandle(a), `${a} and ${b}`).not.toBe(foldHandle(b));
  });
});

describe('the handle key in use', () => {
  test('a first publish with a handle that is taken in another case (outside ASCII) is refused', async () => {
    const { login, publish, connection } = world();
    const first = login();
    const second = login();
    expect((await publish(first, 'Éric')).status).toBe(201);
    const taken = await publish(second, 'éric');
    expect(taken.status).toBe(409);
    expect(await taken.json()).toMatchObject({ error: 'handle_taken', field: 'handle' });
    expect(
      connection.db
        .select({ handle: users.handle })
        .from(users)
        .where(eq(users.id, second.userId))
        .get()?.handle,
    ).toBeNull();
    // Ordinary other names still work.
    expect((await publish(second, 'Érica')).status).toBe(201);
  });

  test('changing the handle: refused when taken in another case, free in another case for oneself', async () => {
    const { login, publish, send, row } = world();
    const first = login();
    const second = login();
    await publish(first, 'Éric');
    await publish(second, 'Zoë');
    const taken = await send('PUT', '/me/handle', second, { handle: 'ÉRIC' });
    expect(taken.status).toBe(409);
    expect(row(second.userId).handle).toBe('Zoë');
    // The account's own handle in another case is a change, and keeps the shape the person typed.
    expect((await send('PUT', '/me/handle', first, { handle: 'éric' })).status).toBe(200);
    expect(row(first.userId)).toMatchObject({ handle: 'éric', handleKey: foldHandle('éric') });
    // The old key is free the moment it is left.
    expect((await send('PUT', '/me/handle', second, { handle: 'Eve' })).status).toBe(200);
    expect(row(second.userId).handleKey).toBe('eve');
  });

  test('the database itself refuses two accounts with one key', () => {
    const { connection } = world();
    addUser(connection, { handle: 'Éric', handleKey: foldHandle('Éric') });
    expect(() => addUser(connection, { handle: 'éric', handleKey: foldHandle('éric') })).toThrow();
  });

  test('a deleted account releases its key, and a return takes the name back only if it is still free', () => {
    const { connection, row } = world();
    const id = addUser(connection, {
      discordId: '100',
      handle: 'Éric',
      handleKey: foldHandle('Éric'),
    });
    softDeleteAccount(connection, keys, id, NOW);
    expect(row(id)).toMatchObject({ handle: null, handleKey: null });
    // Somebody takes the name in another case while the account is away.
    const other = addUser(connection, { handle: 'ÉRIC', handleKey: foldHandle('ÉRIC') });
    const back = loginAccount(connection, keys, '100', NOW + 1);
    expect(back).toMatchObject({ userId: id, returned: true });
    expect(row(id)).toMatchObject({ handle: null, handleKey: null });
    expect(row(other).handle).toBe('ÉRIC');

    // Free again: a second account that returns finds its name free and takes it, with its key.
    const free = addUser(connection, {
      discordId: '200',
      handle: 'Zoë',
      handleKey: foldHandle('Zoë'),
    });
    softDeleteAccount(connection, keys, free, NOW);
    expect(loginAccount(connection, keys, '200', NOW + 2).returned).toBe(true);
    expect(row(free)).toMatchObject({ handle: 'Zoë', handleKey: foldHandle('Zoë') });
  });
});

describe('the check on the accounts that already exist (migration 0010)', () => {
  /** A database as it was before the key: migrated to 0009 only, with accounts in it. */
  function oldDatabase() {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const connection = openDatabase(join(dir.path, 'soaptank.sqlite'));
    cleanups.push(() => connection.close());
    migrateDatabase(connection, migrationsUpTo(10, join(dir.path, 'old-migrations')));
    return connection;
  }

  const handleKeys = (connection: Connection) =>
    connection.sqlite.query('select id, handle, handle_key from users order by id').all() as {
      id: string;
      handle: string | null;
      handle_key: string | null;
    }[];

  test('every existing handle gets its key at the next start; accounts without one stay without', () => {
    const connection = oldDatabase();
    connection.sqlite.run(
      "insert into users (id, handle, created_at) values ('a', 'Ada', 1), ('b', 'Éric', 1), ('c', null, 1)",
    );

    migrateDatabase(connection);

    expect(handleKeys(connection)).toEqual([
      { id: 'a', handle: 'Ada', handle_key: 'ada' },
      { id: 'b', handle: 'Éric', handle_key: 'éric' },
      { id: 'c', handle: null, handle_key: null },
    ]);
    // Done once: a second start changes nothing.
    expect(backfillHandleKeys(connection)).toBe(0);
    // And the new key is enforced from now on.
    expect(() =>
      connection.sqlite.run(
        "insert into users (id, handle, handle_key, created_at) values ('d', 'éric', 'éric', 1)",
      ),
    ).toThrow(/UNIQUE/);
  });

  test('two existing handles that are one once folded stop the start, change nothing, and name both accounts', () => {
    const connection = oldDatabase();
    connection.sqlite.run(
      "insert into users (id, handle, created_at) values ('a', 'Ada', 1), ('b', 'Éric', 1), ('c', 'éric', 2)",
    );

    expect(() => migrateDatabase(connection)).toThrow(
      /"Éric" \(account b\) and "éric" \(account c\)/,
    );
    // Nothing was keyed: the check is all or nothing.
    expect(handleKeys(connection).map((r) => r.handle_key)).toEqual([null, null, null]);

    // The maintainer renames one by hand, and the next start goes through.
    connection.sqlite.run("update users set handle = 'Éric the Second' where id = 'c'");
    migrateDatabase(connection);
    expect(handleKeys(connection).map((r) => r.handle_key)).toEqual([
      'ada',
      'éric',
      'éric the second',
    ]);
  });

  test('a key that is already there counts as holding its name', () => {
    const connection = oldDatabase();
    migrateDatabase(connection);
    connection.sqlite.run(
      "insert into users (id, handle, handle_key, created_at) values ('a', 'Éric', 'éric', 1)",
    );
    // An account whose key was never set (made by something that did not know the key).
    connection.sqlite.run("insert into users (id, handle, created_at) values ('b', 'éric', 2)");
    expect(() => backfillHandleKeys(connection)).toThrow(/account a/);
  });

  test('the message gives a command that really clears the block', () => {
    const connection = oldDatabase();
    migrateDatabase(connection);
    connection.sqlite.run(
      "insert into users (id, handle, handle_key, created_at) values ('a', 'Éric', 'éric', 1)",
    );
    connection.sqlite.run("insert into users (id, handle, created_at) values ('b', 'éric', 2)");
    let message = '';
    try {
      backfillHandleKeys(connection);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("handle_key = null where id = '<account>'");
    // The rename the message asks for, run on the account that is blocked, lets the next start go on.
    connection.sqlite.run(
      "update users set handle = 'Éric the Second', handle_key = null where id = 'b'",
    );
    expect(backfillHandleKeys(connection)).toBe(1);
  });

  test('the unique index itself refuses a second account with the same key (the backstop under a race)', () => {
    const connection = oldDatabase();
    migrateDatabase(connection);
    connection.sqlite.run(
      "insert into users (id, handle, handle_key, created_at) values ('a', 'Éric', 'éric', 1)",
    );
    expect(() =>
      connection.sqlite.run(
        "insert into users (id, handle, handle_key, created_at) values ('b', 'éRIC', 'éric', 2)",
      ),
    ).toThrow(/UNIQUE constraint failed: users\.handle_key/);
  });
});
