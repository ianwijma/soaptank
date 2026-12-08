import { afterEach, describe, expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { asc, eq } from 'drizzle-orm';
import { banAccount, eraseAccount, loginAccount, unbanAccount } from '../src/accounts';
import { openDatabase } from '../src/db';
import { defaultMigrationsFolder, migrateDatabase } from '../src/migrate';
import { deriveKeys } from '../src/crypto';
import { bans, moderationLog, users } from '../src/schema';
import { NOW, TEST_AUTH, addUser, throwawayDatabase, throwawayDirectory } from './helpers';
import { closeWorldsAfterEach, moderationWorld } from './moderation-world';

/**
 * The ban history (decisions 141 and 142): one row per ban, several over time, only the one in
 * force blocks, unbanning keeps the row, a removed ban is gone from every view and stays in the
 * database. The login lane's tests of `banAccount` and `unbanAccount` (accounts.test.ts) run
 * unchanged beside these.
 */

closeWorldsAfterEach();

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const rows = (connection: ReturnType<typeof throwawayDatabase>, userId?: string) =>
  connection.db
    .select()
    .from(bans)
    .where(userId === undefined ? undefined : eq(bans.userId, userId))
    .orderBy(asc(bans.id))
    .all();

describe('the ban history', () => {
  test('a ban is a row with when, who and why; unbanning ends it and keeps it; a second ban is a second row', () => {
    const connection = throwawayDatabase();
    cleanups.push(() => connection.close());
    const moderator = addUser(connection, { discordId: 'm', role: 'moderator' });
    const id = addUser(connection, { discordId: '1' });

    expect(banAccount(connection, id, NOW, { by: moderator, reason: 'spam' })).toBe(true);
    expect(banAccount(connection, id, NOW + 1)).toBe(false);
    expect(rows(connection, id)).toEqual([
      {
        id: 1,
        userId: id,
        givenAt: NOW,
        givenBy: moderator,
        reason: 'spam',
        endedAt: null,
        endedBy: null,
        removedAt: null,
        removedBy: null,
      },
    ]);
    expect(unbanAccount(connection, id, { now: NOW + 10, by: moderator })).toBe(true);
    expect(rows(connection, id)[0]).toMatchObject({ endedAt: NOW + 10, endedBy: moderator });
    expect(connection.db.select().from(users).where(eq(users.id, id)).get()!.bannedAt).toBeNull();

    expect(banAccount(connection, id, NOW + 20, { by: moderator, reason: 'again' })).toBe(true);
    expect(rows(connection, id).map((b) => [b.givenAt, b.endedAt])).toEqual([
      [NOW, NOW + 10],
      [NOW + 20, null],
    ]);
  });

  test('the rows are never erased and only get their end and removal marks, once each', () => {
    const connection = throwawayDatabase();
    cleanups.push(() => connection.close());
    const id = addUser(connection, { discordId: '1' });
    banAccount(connection, id, NOW, { reason: 'x' });
    const refused = (statement: string) => {
      try {
        connection.sqlite.run(statement);
      } catch (error) {
        return String(error);
      }
      return 'allowed';
    };
    expect(refused('delete from bans')).toMatch(/never erased/);
    // An end has its time: no giver of an end before there is one.
    expect(refused(`update bans set ended_by = '${id}'`)).toMatch(/CHECK/);
    expect(refused("update bans set reason = 'other'")).toMatch(/only ever gets/);
    expect(refused('update bans set given_at = 1')).toMatch(/only ever gets/);
    expect(refused(`update bans set ended_at = ${NOW + 1}`)).toBe('allowed');
    expect(refused(`update bans set ended_at = ${NOW + 2}`)).toMatch(/only ever gets/);
    expect(refused(`update bans set removed_at = ${NOW + 3}`)).toMatch(/CHECK/);
    expect(refused(`update bans set removed_at = ${NOW + 3}, removed_by = '${id}'`)).toBe(
      'allowed',
    );
    expect(refused(`update bans set removed_at = ${NOW + 4}, removed_by = '${id}'`)).toMatch(
      /only ever gets/,
    );
    // Two bans in force for one account cannot be.
    connection.sqlite.run(`insert into bans (user_id, given_at) values ('${id}', ${NOW + 5})`);
    expect(refused(`insert into bans (user_id, given_at) values ('${id}', ${NOW + 6})`)).toMatch(
      /UNIQUE/,
    );
  });

  test('a ban kept by the Discord id after an erasure: the new account has a row without a giver, and one unban ends both', () => {
    const connection = throwawayDatabase();
    cleanups.push(() => connection.close());
    const keys = deriveKeys(TEST_AUTH.secret);
    const first = loginAccount(connection, keys, '555', NOW).userId;
    banAccount(connection, first, NOW + 1, { by: null, reason: 'x' });
    eraseAccount(connection, keys, first, NOW + 2);
    const second = loginAccount(connection, keys, '555', NOW + 3).userId;
    expect(second).not.toBe(first);
    expect(rows(connection, second)).toMatchObject([
      { givenAt: NOW + 3, givenBy: null, reason: null, endedAt: null },
    ]);
    expect(unbanAccount(connection, second, { now: NOW + 4 })).toBe(true);
    expect(rows(connection).map((b) => b.endedAt)).toEqual([NOW + 4, NOW + 4]);
    expect(
      connection.db.select().from(users).where(eq(users.id, first)).get()!.banDiscordId,
    ).toBeNull();
  });

  test('migration 0005 gives an account that is banned already a row; the rest is as before', () => {
    const dir = throwawayDirectory();
    cleanups.push(dir.remove);
    const connection = openDatabase(join(dir.path, 'soaptank.sqlite'));
    cleanups.push(() => connection.close());
    // The migrations as they were before this one.
    const source = defaultMigrationsFolder();
    const journal = JSON.parse(readFileSync(join(source, 'meta', '_journal.json'), 'utf8')) as {
      entries: { tag: string }[];
    };
    const kept = journal.entries.slice(0, 5);
    const old = join(dir.path, 'old');
    mkdirSync(join(old, 'meta'), { recursive: true });
    for (const entry of kept)
      copyFileSync(join(source, `${entry.tag}.sql`), join(old, `${entry.tag}.sql`));
    writeFileSync(
      join(old, 'meta', '_journal.json'),
      JSON.stringify({ ...journal, entries: kept }),
    );
    migrateDatabase(connection, old);
    connection.sqlite.run(
      `insert into users (id, discord_id, created_at, banned_at) values ('b', 'd1', 1, 77), ('c', 'd2', 1, null)`,
    );
    migrateDatabase(connection);
    expect(rows(connection)).toMatchObject([
      { userId: 'b', givenAt: 77, givenBy: null, endedAt: null, removedAt: null },
    ]);
    expect(connection.db.select().from(users).where(eq(users.id, 'b')).get()).toMatchObject({
      bannedAt: 77,
      reportBlockedAt: null,
    });
  });
});

describe('POST /moderation/bans/:id/remove', () => {
  function banned() {
    const w = moderationWorld();
    const mod = w.moderator('mod');
    const boss = w.owner();
    const victim = addUser(w.connection, { discordId: 'v', handle: 'victim' });
    return { ...w, mod, boss, victim };
  }

  test('the owner removes a ban that ended: it is gone from the view and the chip, the row stays, the log says so', async () => {
    const { connection, clock, post, get, mod, boss, victim } = banned();
    clock.now = NOW + 100;
    await post(mod, `/moderation/accounts/${victim}/ban`, { reason: 'first' });
    clock.now = NOW + 200;
    await post(mod, `/moderation/accounts/${victim}/unban`, {});
    clock.now = NOW + 300;
    await post(mod, `/moderation/accounts/${victim}/ban`, { reason: 'second' });
    clock.now = NOW + 400;
    await post(mod, `/moderation/accounts/${victim}/unban`, {});

    const before = (await (await get(boss, `/moderation/users/${victim}`)).json()) as any;
    expect(before.chips.bannedBefore).toMatchObject({ count: 2, lastGivenAt: NOW + 300 });

    clock.now = NOW + 500;
    const response = await post(boss, '/moderation/bans/2/remove', { reason: 'it was a mistake' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, lifted: false });

    const after = (await (await get(boss, `/moderation/users/${victim}`)).json()) as any;
    expect(after.chips.bannedBefore).toEqual({
      count: 1,
      lastGivenAt: NOW + 100,
      lastEndedAt: NOW + 200,
    });
    expect(after.bans.map((b: { id: number }) => b.id)).toEqual([1]);
    // The row is still there, marked.
    expect(rows(connection, victim).map((b) => [b.id, b.removedAt, b.removedBy])).toEqual([
      [1, null, null],
      [2, NOW + 500, boss.userId],
    ]);
    const entry = connection.db
      .select()
      .from(moderationLog)
      .where(eq(moderationLog.action, 'ban_removed'))
      .get();
    expect(entry).toMatchObject({
      actorId: boss.userId,
      targetType: 'user',
      targetId: victim,
      note: 'it was a mistake',
      createdAt: NOW + 500,
    });
    // Once.
    expect((await post(boss, '/moderation/bans/2/remove', {})).status).toBe(409);
  });

  test('removing the ban in force lifts it: the account may act again', async () => {
    const { connection, clock, post, mod, boss, victim } = banned();
    clock.now = NOW + 100;
    await post(mod, `/moderation/accounts/${victim}/ban`, { reason: 'wrong person' });
    clock.now = NOW + 200;
    const response = await post(boss, '/moderation/bans/1/remove', {});
    expect(await response.json()).toEqual({ ok: true, lifted: true });
    expect(connection.db.select().from(users).where(eq(users.id, victim)).get()).toMatchObject({
      bannedAt: null,
    });
    expect(rows(connection, victim)[0]).toMatchObject({
      endedAt: NOW + 200,
      endedBy: boss.userId,
      removedAt: NOW + 200,
    });
  });

  test('undoing a moderator period does not bring back a ban the owner removed', async () => {
    const { connection, clock, post, mod, boss, victim } = banned();
    clock.now = NOW + 100;
    await post(mod, `/moderation/accounts/${victim}/ban`, { reason: 'x' });
    clock.now = NOW + 200;
    await post(mod, `/moderation/accounts/${victim}/unban`, {});
    clock.now = NOW + 300;
    await post(boss, '/moderation/bans/1/remove', {});
    clock.now = NOW + 400;
    const response = await post(boss, `/moderation/accounts/${mod.userId}/undo-period`, {
      from: NOW + 150,
      to: NOW + 250,
    });
    expect(await response.json()).toMatchObject({ ok: true, undone: 0 });
    expect(connection.db.select().from(users).where(eq(users.id, victim)).get()).toMatchObject({
      bannedAt: null,
    });
    expect(rows(connection, victim)).toHaveLength(1);
  });

  test('removing the ban of an account that started banned from a kept Discord id ends the erased original too', async () => {
    const { connection, clock, post, boss } = banned();
    const keys = deriveKeys(TEST_AUTH.secret);
    const first = loginAccount(connection, keys, '555', NOW).userId;
    banAccount(connection, first, NOW + 1, { reason: 'x' });
    eraseAccount(connection, keys, first, NOW + 2);
    const second = loginAccount(connection, keys, '555', NOW + 3).userId;
    clock.now = NOW + 10;
    const secondBan = rows(connection, second)[0]!.id;
    expect((await post(boss, `/moderation/bans/${secondBan}/remove`, {})).status).toBe(200);
    // The original ban ended with the id (it stays in the shell's history, not removed).
    expect(rows(connection, first)[0]).toMatchObject({ endedAt: NOW + 10, removedAt: null });
    expect(rows(connection, second)[0]).toMatchObject({ endedAt: NOW + 10, removedAt: NOW + 10 });
  });

  test('only the owner; unknown and badly written ids are 404; a bad reason is 400; nothing changes', async () => {
    const { connection, clock, post, login, mod, boss, victim } = banned();
    clock.now = NOW + 100;
    await post(mod, `/moderation/accounts/${victim}/ban`, { reason: 'x' });
    const player = login({ discordId: 'p' });
    for (const who of [mod, player, null])
      expect([401, 403]).toContain((await post(who, '/moderation/bans/1/remove', {})).status);
    expect((await post(boss, '/moderation/bans/99/remove', {})).status).toBe(404);
    for (const id of ['0', 'abc', '1.5', '-1', '01'])
      expect((await post(boss, `/moderation/bans/${id}/remove`, {})).status).toBe(404);
    expect((await post(boss, '/moderation/bans/1/remove', { reason: 5 })).status).toBe(400);
    expect((await post(boss, '/moderation/bans/1/remove', { other: 1 })).status).toBe(400);
    expect(rows(connection, victim)[0]).toMatchObject({ endedAt: null, removedAt: null });
  });
});
