import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import {
  banAccount,
  eraseAccount,
  loginAccount,
  putCreditBack,
  softDeleteAccount,
  unbanAccount,
} from '../src/accounts';
import { deriveKeys, sha256Hex, unscramble } from '../src/crypto';
import type { Connection } from '../src/db';
import { newId } from '../src/ids';
import { packEntries, packs, sessions, users } from '../src/schema';
import { NOW, addTank, addUser, throwawayDatabase } from './helpers';

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});
function database() {
  const connection = throwawayDatabase();
  open.push(connection);
  return connection;
}

const keys = deriveKeys('a-test-secret-that-is-at-least-32-characters-long');
const DAY = 24 * 60 * 60 * 1000;
function account(c: Connection, id: string) {
  return c.db.select().from(users).where(eq(users.id, id)).get()!;
}
/** A tank by the account, and a pack entry that copies it with the account's handle. */
function packCopy(c: Connection, owner: string, handle: string | null) {
  const tank = addTank(c, owner);
  const packId = newId();
  c.db
    .insert(packs)
    .values({ id: packId, kind: 'weekly-top', week: packId, perTier: 3, builtAt: NOW })
    .run();
  c.db
    .insert(packEntries)
    .values({
      packId,
      tier: 1,
      rank: 1,
      tankId: tank,
      version: 1,
      name: 'A',
      publisherHandle: handle,
      code: 'c',
    })
    .run();
  return { tank, packId };
}
function credit(c: Connection, packId: string) {
  return c.db.select().from(packEntries).where(eq(packEntries.packId, packId)).get()!
    .publisherHandle;
}
function session(c: Connection, userId: string) {
  c.db
    .insert(sessions)
    .values({
      idHash: sha256Hex(newId()),
      userId,
      createdAt: NOW,
      lastSeenAt: NOW,
      expiresAt: NOW + DAY,
      twoStep: false,
    })
    .run();
}

describe('the keys and the scramble', () => {
  test('a short secret is refused', () => {
    expect(() => deriveKeys('short')).toThrow(/at least 32/);
  });
});

describe('loginAccount', () => {
  test('a new Discord id makes an account, the same one again finds it', () => {
    const c = database();
    const first = loginAccount(c, keys, '100', NOW);
    expect(first).toMatchObject({ created: true, returned: false });
    expect(account(c, first.userId)).toMatchObject({
      discordId: '100',
      handle: null,
      role: 'player',
      bannedAt: null,
      createdAt: NOW,
    });
    const again = loginAccount(c, keys, '100', NOW + 1);
    expect(again).toEqual({ userId: first.userId, created: false, returned: false });
    expect(c.db.select().from(users).all()).toHaveLength(1);
  });

  test('a soft-deleted person who logs in again gets the same account back, with the name', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    const { packId } = packCopy(c, id, 'Ada');
    expect(softDeleteAccount(c, keys, id, NOW + 1)).toBe(true);
    expect(credit(c, packId)).toBeNull();
    const back = loginAccount(c, keys, '100', NOW + 2);
    expect(back).toEqual({ userId: id, created: false, returned: true });
    expect(account(c, id)).toMatchObject({
      discordId: '100',
      handle: 'Ada',
      deletedAt: null,
      keptDiscordId: null,
      keptHandle: null,
    });
    expect(credit(c, packId)).toBe('Ada');
    expect(c.db.select().from(users).all()).toHaveLength(1);
  });

  test('a name that somebody took meanwhile is not given back, and the credit stays empty', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    const { packId } = packCopy(c, id, 'Ada');
    softDeleteAccount(c, keys, id, NOW + 1);
    // Anybody may take it once it is released, whatever the letter case.
    addUser(c, { discordId: '200', handle: 'ADA' });
    const back = loginAccount(c, keys, '100', NOW + 2);
    expect(back.returned).toBe(true);
    expect(account(c, id)).toMatchObject({ handle: null, keptHandle: null, deletedAt: null });
    expect(credit(c, packId)).toBeNull();
    // They pick a new name later; the credit follows it.
    c.db.transaction((tx) => {
      tx.update(users).set({ handle: 'Ada2' }).where(eq(users.id, id)).run();
      putCreditBack(tx, id, 'Ada2');
    });
    expect(credit(c, packId)).toBe('Ada2');
  });

  test('a returning ban stays: a banned person who deletes and returns is still banned', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    banAccount(c, id, NOW);
    softDeleteAccount(c, keys, id, NOW + 1);
    expect(account(c, id).bannedAt).toBe(NOW);
    loginAccount(c, keys, '100', NOW + 2);
    expect(account(c, id).bannedAt).toBe(NOW);
  });

  test('the moderator role and the tanks stay with the account through a deletion and a return', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada', role: 'moderator' });
    const tank = addTank(c, id);
    softDeleteAccount(c, keys, id, NOW + 1);
    loginAccount(c, keys, '100', NOW + 2);
    expect(account(c, id).role).toBe('moderator');
    expect(c.sqlite.query('select owner_id from tanks where id = ?').get(tank)).toEqual({
      owner_id: id,
    });
  });

  test('an account with no handle yet is deleted and returned without one', () => {
    const c = database();
    const id = addUser(c, { discordId: '100' });
    softDeleteAccount(c, keys, id, NOW + 1);
    expect(account(c, id).keptHandle).toBeNull();
    loginAccount(c, keys, '100', NOW + 2);
    expect(account(c, id)).toMatchObject({ handle: null, discordId: '100' });
  });
});

describe('softDeleteAccount', () => {
  test('releases the username at once, ends every session, and keeps the rest', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    const other = addUser(c, { discordId: '200' });
    session(c, id);
    session(c, id);
    session(c, other);
    const tank = addTank(c, id);
    expect(softDeleteAccount(c, keys, id, NOW + 5)).toBe(true);
    const row = account(c, id);
    expect(row).toMatchObject({
      deletedAt: NOW + 5,
      discordId: null,
      handle: null,
      keptDiscordId: '100',
      erasedAt: null,
    });
    expect(
      c.db
        .select()
        .from(sessions)
        .all()
        .map((s) => s.userId),
    ).toEqual([other]);
    expect(c.sqlite.query('select owner_id from tanks where id = ?').get(tank)).toEqual({
      owner_id: id,
    });
    // The name is free at once.
    addUser(c, { handle: 'ada' });
  });

  test('the old username is kept scrambled: not readable from the row, readable with the key', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    softDeleteAccount(c, keys, id, NOW);
    const kept = account(c, id).keptHandle!;
    expect(kept).not.toContain('Ada');
    expect(unscramble(keys, kept, id)).toBe('Ada');
    expect(
      unscramble(deriveKeys('another-test-secret-that-is-at-least-32-chars'), kept, id),
    ).toBeNull();
    expect(unscramble(keys, kept.slice(0, -2) + 'AA', id)).toBeNull();
    expect(unscramble(keys, 'Ada', id)).toBeNull();
    // Tied to its account: copied to another account's row it does not open.
    expect(unscramble(keys, kept, 'another-account')).toBeNull();
  });

  test('a stored name that cannot be opened (a changed key) gives a return with no name', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    softDeleteAccount(c, keys, id, NOW);
    const elsewhere = deriveKeys('another-test-secret-that-is-at-least-32-chars');
    expect(loginAccount(c, elsewhere, '100', NOW + 1).returned).toBe(true);
    expect(account(c, id)).toMatchObject({ handle: null, keptHandle: null, deletedAt: null });
  });

  test('works for a banned account too, and twice does nothing the second time', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    banAccount(c, id, NOW);
    expect(softDeleteAccount(c, keys, id, NOW + 1)).toBe(true);
    expect(softDeleteAccount(c, keys, id, NOW + 2)).toBe(false);
    expect(softDeleteAccount(c, keys, 'nobody', NOW)).toBe(false);
    expect(account(c, id).deletedAt).toBe(NOW + 1);
  });

  test('a name put on a pack copy is the account’s own: nothing else is accepted', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    const { packId } = packCopy(c, id, 'Ada');
    expect(() => c.db.transaction((tx) => putCreditBack(tx, id, 'Eve'))).toThrow(/own copy/);
    expect(credit(c, packId)).toBe('Ada');
  });
});

describe('eraseAccount', () => {
  test('wipes the Discord id and the old name, so the person cannot return; tanks and reports stay', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    const tank = addTank(c, id);
    c.sqlite.run(
      "insert into reports (id, tank_id, reporter_id, reason, created_at) values ('r1', ?, ?, 'spam_or_copy', 1)",
      [tank, id],
    );
    softDeleteAccount(c, keys, id, NOW + 1);
    expect(eraseAccount(c, keys, id, NOW + 2)).toBe(true);
    expect(account(c, id)).toMatchObject({
      discordId: null,
      keptDiscordId: null,
      keptHandle: null,
      handle: null,
      erasedAt: NOW + 2,
      deletedAt: NOW + 1,
      banDiscordId: null,
    });
    // Not banned: nothing in the row says the Discord id.
    expect(JSON.stringify(account(c, id))).not.toContain('"100"');
    expect(c.sqlite.query('select count(*) as n from tanks where owner_id = ?').get(id)).toEqual({
      n: 1,
    });
    expect(c.sqlite.query('select count(*) as n from reports').get()).toEqual({ n: 1 });
    // A person who logs in with that Discord id now gets a new account with nothing from the old.
    const next = loginAccount(c, keys, '100', NOW + 3);
    expect(next.created).toBe(true);
    expect(next.userId).not.toBe(id);
    expect(account(c, next.userId)).toMatchObject({ handle: null, bannedAt: null });
  });

  test('an account that is not deleted yet is deleted first, in the same step', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    session(c, id);
    expect(eraseAccount(c, keys, id, NOW)).toBe(true);
    expect(account(c, id)).toMatchObject({ deletedAt: NOW, erasedAt: NOW, handle: null });
    expect(c.db.select().from(sessions).all()).toHaveLength(0);
    expect(eraseAccount(c, keys, id, NOW + 1)).toBe(false);
    expect(eraseAccount(c, keys, 'nobody', NOW)).toBe(false);
  });

  test('banned, then erased, then logs in again: still banned, by the plain Discord id kept for the ban', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    banAccount(c, id, NOW);
    eraseAccount(c, keys, id, NOW + 1);
    // The id is kept in the ban column only: not live, not as a way back to the old account.
    expect(account(c, id)).toMatchObject({
      discordId: null,
      keptDiscordId: null,
      keptHandle: null,
      banDiscordId: '100',
      erasedAt: NOW + 1,
    });
    const next = loginAccount(c, keys, '100', NOW + 2);
    expect(next.created).toBe(true);
    expect(next.userId).not.toBe(id);
    expect(account(c, next.userId)).toMatchObject({ bannedAt: NOW + 2, banDiscordId: '100' });
    // Another Discord id is not banned.
    expect(account(c, loginAccount(c, keys, '101', NOW + 2).userId).bannedAt).toBeNull();
  });

  test('a ban of an erased account holds for its Discord id and no other one', () => {
    const c = database();
    const id = addUser(c, { discordId: '100' });
    banAccount(c, id, NOW);
    eraseAccount(c, keys, id, NOW);
    for (const other of ['1000', '10', '100 ', '101'])
      expect(account(c, loginAccount(c, keys, other, NOW + 1).userId).bannedAt).toBeNull();
    expect(account(c, loginAccount(c, keys, '100', NOW + 1).userId).bannedAt).toBe(NOW + 1);
  });

  test('unbanning an erased account lifts the ban for the Discord id, and for the account it started', () => {
    const c = database();
    const id = addUser(c, { discordId: '100' });
    banAccount(c, id, NOW);
    eraseAccount(c, keys, id, NOW + 1);
    const next = loginAccount(c, keys, '100', NOW + 2).userId;
    expect(account(c, next).bannedAt).toBe(NOW + 2);
    unbanAccount(c, next);
    expect(account(c, next)).toMatchObject({ bannedAt: null, banDiscordId: null });
    expect(account(c, id).banDiscordId).toBeNull();
    // A third account with that Discord id (after the second is erased too) starts free.
    eraseAccount(c, keys, next, NOW + 3);
    expect(account(c, loginAccount(c, keys, '100', NOW + 4).userId).bannedAt).toBeNull();
  });

  test('unbanning the erased account lifts the ban on the account that started banned from it', () => {
    const c = database();
    const id = addUser(c, { discordId: '100' });
    banAccount(c, id, NOW);
    eraseAccount(c, keys, id, NOW + 1);
    const next = loginAccount(c, keys, '100', NOW + 2).userId;
    unbanAccount(c, id);
    expect(account(c, next)).toMatchObject({ bannedAt: null, banDiscordId: null });
    expect(account(c, id)).toMatchObject({ bannedAt: null, banDiscordId: null });
  });

  test('banned, then unbanned, then erased: no Discord id is kept and a new login is free', () => {
    const c = database();
    const id = addUser(c, { discordId: '100' });
    banAccount(c, id, NOW);
    unbanAccount(c, id);
    eraseAccount(c, keys, id, NOW + 1);
    expect(account(c, id)).toMatchObject({
      discordId: null,
      keptDiscordId: null,
      banDiscordId: null,
    });
    expect(JSON.stringify(account(c, id))).not.toContain('"100"');
    expect(account(c, loginAccount(c, keys, '100', NOW + 2).userId).bannedAt).toBeNull();
  });
});

describe('banAccount', () => {
  test('marks once: banning again keeps the first time', () => {
    const c = database();
    const id = addUser(c);
    expect(banAccount(c, id, NOW)).toBe(true);
    expect(banAccount(c, id, NOW + 5)).toBe(false);
    expect(banAccount(c, 'nobody', NOW)).toBe(false);
    expect(account(c, id).bannedAt).toBe(NOW);
  });

  test('unbanning says whether there was a ban to lift', () => {
    const c = database();
    const id = addUser(c);
    expect(unbanAccount(c, id)).toBe(false);
    banAccount(c, id, NOW);
    expect(unbanAccount(c, id)).toBe(true);
    expect(unbanAccount(c, id)).toBe(false);
    expect(unbanAccount(c, 'nobody')).toBe(false);
  });

  test('a ban carried by an account that started banned goes on to a third account', () => {
    const c = database();
    const first = addUser(c, { discordId: '100' });
    banAccount(c, first, NOW);
    eraseAccount(c, keys, first, NOW + 1);
    const second = loginAccount(c, keys, '100', NOW + 2).userId;
    eraseAccount(c, keys, second, NOW + 3);
    expect(account(c, second).banDiscordId).toBe('100');
    expect(account(c, loginAccount(c, keys, '100', NOW + 4).userId).bannedAt).toBe(NOW + 4);
  });

  test('a ban put on a soft-deleted account is kept through the erasure', () => {
    const c = database();
    const id = addUser(c, { discordId: '100', handle: 'Ada' });
    softDeleteAccount(c, keys, id, NOW);
    banAccount(c, id, NOW + 1);
    eraseAccount(c, keys, id, NOW + 2);
    expect(account(c, id).banDiscordId).toBe('100');
    expect(account(c, loginAccount(c, keys, '100', NOW + 3).userId).bannedAt).toBe(NOW + 3);
  });
});
