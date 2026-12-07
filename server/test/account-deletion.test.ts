import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { banHash, deriveKeys } from '../src/crypto';
import { moderationLog, sessions, tanks, users } from '../src/schema';
import { NOW, TEST_AUTH, addTank, addUser } from './helpers';
import { closeWorldsAfterEach, moderationWorld } from './moderation-world';

/**
 * Deleting your own account (decision 73) and erasure on request by the owner (74, 82). What a
 * return gets back is in accounts.test.ts and discord-login.test.ts.
 */

closeWorldsAfterEach();

const keys = deriveKeys(TEST_AUTH.secret);

describe('POST /me/delete-account', () => {
  test('a soft delete: the handle is free, the session is over, the tanks stay under "deleted user", the addresses are purged', async () => {
    const w = moderationWorld();
    const ann = w.login({ discordId: '4001', handle: 'Ann' });
    const tank = addTank(w.connection, ann.userId, { name: 'Ann tank' });

    const response = await w.post(ann, '/me/delete-account', {});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toMatch(/soaptank_session=;/);

    expect(
      w.connection.db.select().from(users).where(eq(users.id, ann.userId)).get(),
    ).toMatchObject({
      deletedAt: NOW,
      discordId: null,
      handle: null,
      keptDiscordId: '4001',
      erasedAt: null,
    });
    // The old session is gone: the cookie opens nothing.
    expect(w.connection.db.select().from(sessions).all()).toHaveLength(0);
    expect((await w.get(ann, '/me/account')).status).toBe(401);
    // The name is free for anybody at once.
    expect(addUser(w.connection, { handle: 'Ann', discordId: '9' })).toBeTruthy();
    // The tank stays, under "deleted user".
    const shown = (await (await w.get(null, `/tanks/${tank}`)).json()) as any;
    expect(shown.publisher).toEqual({ id: null, handle: null });
    expect(w.purged).toEqual([[`/tanks/${tank}`, `/tanks/${tank}/versions/1`]]);
    // Nothing a moderator did: no log entry.
    expect(w.connection.db.select().from(moderationLog).all()).toEqual([]);
  });

  test('a banned account may delete itself, and the ban stays', async () => {
    const w = moderationWorld();
    const bad = w.login({ discordId: '4002', handle: 'Bad', bannedAt: NOW - 1 });
    expect((await w.post(bad, '/me/delete-account', {})).status).toBe(200);
    expect(
      w.connection.db.select().from(users).where(eq(users.id, bad.userId)).get(),
    ).toMatchObject({ bannedAt: NOW - 1, deletedAt: NOW, keptDiscordId: '4002' });
  });

  test('a moderator or the owner may delete their own account too', async () => {
    const w = moderationWorld();
    const mod = w.moderator('mod');
    expect((await w.post(mod, '/me/delete-account', {})).status).toBe(200);
    const boss = w.owner();
    expect((await w.post(boss, '/me/delete-account', {})).status).toBe(200);
  });

  test('a failed purge does not undo the deletion', async () => {
    const w = moderationWorld();
    const ann = w.login({ discordId: '4003', handle: 'Ann' });
    addTank(w.connection, ann.userId);
    w.purge.failWith = new Error('cloudflare down');
    const quiet = console.error;
    console.error = () => {};
    try {
      expect((await w.post(ann, '/me/delete-account', {})).status).toBe(200);
    } finally {
      console.error = quiet;
    }
    expect(
      w.connection.db.select().from(users).where(eq(users.id, ann.userId)).get()!.deletedAt,
    ).toBe(NOW);
  });

  test('needs a session, takes no body, and only the game may ask', async () => {
    const w = moderationWorld();
    const ann = w.login({ discordId: '4004', handle: 'Ann' });
    expect((await w.post(null, '/me/delete-account', {})).status).toBe(401);
    expect((await w.post(ann, '/me/delete-account', { userId: 'someone-else' })).status).toBe(400);
    expect(
      (await w.post(ann, '/me/delete-account', {}, { Origin: 'https://evil.example' })).status,
    ).toBe(403);
    expect(
      (
        await w.app.request('/me/delete-account', {
          method: 'GET',
          headers: { Cookie: ann.cookie },
        })
      ).status,
    ).not.toBe(200);
    expect(
      w.connection.db.select().from(users).where(eq(users.id, ann.userId)).get()!.deletedAt,
    ).toBeNull();
  });

  test("it deletes the account of the session and nobody else's", async () => {
    const w = moderationWorld();
    const ann = w.login({ discordId: '4005', handle: 'Ann' });
    const bob = w.login({ discordId: '4006', handle: 'Bob' });
    await w.post(ann, '/me/delete-account', {});
    expect(
      w.connection.db.select().from(users).where(eq(users.id, bob.userId)).get(),
    ).toMatchObject({ deletedAt: null, handle: 'Bob' });
    expect((await w.get(bob, '/me/account')).status).toBe(200);
  });
});

describe('POST /moderation/accounts/:id/erase', () => {
  test('the owner erases a deleted account: no Discord id, no old name, tanks stay, logged, never returns', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const ann = w.login({ discordId: '4101', handle: 'Ann' });
    const tank = addTank(w.connection, ann.userId);
    await w.post(ann, '/me/delete-account', {});
    w.purged.length = 0;
    w.clock.now = NOW + 10;

    const response = await w.post(boss, `/moderation/accounts/${ann.userId}/erase`, {
      reason: 'asked through Discord',
    });
    expect(response.status).toBe(200);
    expect(
      w.connection.db.select().from(users).where(eq(users.id, ann.userId)).get(),
    ).toMatchObject({
      discordId: null,
      keptDiscordId: null,
      keptHandle: null,
      handle: null,
      erasedAt: NOW + 10,
      banHash: null,
    });
    expect(w.connection.db.select().from(tanks).where(eq(tanks.id, tank)).get()).toBeTruthy();
    expect(w.connection.db.select().from(moderationLog).all()).toMatchObject([
      {
        action: 'account_erased',
        actorId: boss.userId,
        targetType: 'user',
        targetId: ann.userId,
        note: 'asked through Discord',
        createdAt: NOW + 10,
      },
    ]);
    expect(w.purged).toEqual([[`/tanks/${tank}`, `/tanks/${tank}/versions/1`]]);
    // Twice is 409, and writes nothing.
    expect((await w.post(boss, `/moderation/accounts/${ann.userId}/erase`, {})).status).toBe(409);
    expect(w.connection.db.select().from(moderationLog).all()).toHaveLength(1);
  });

  test('a live account is erased too: its sessions end; a banned one keeps the hash of its Discord id', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const bad = w.login({ discordId: '4102', handle: 'Bad', bannedAt: NOW - 1 });
    expect((await w.post(boss, `/moderation/accounts/${bad.userId}/erase`, {})).status).toBe(200);
    expect(
      w.connection.db.select().from(sessions).where(eq(sessions.userId, bad.userId)).all(),
    ).toEqual([]);
    expect(
      w.connection.db.select().from(users).where(eq(users.id, bad.userId)).get()!.banHash,
    ).toBe(banHash(keys, '4102'));
  });

  test('an erased moderator is no moderator any more and leaves the list', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const mod = w.moderator('mod');
    expect((await w.post(boss, `/moderation/accounts/${mod.userId}/erase`, {})).status).toBe(200);
    expect(w.connection.db.select().from(users).where(eq(users.id, mod.userId)).get()!.role).toBe(
      'player',
    );
    const list = (await (await w.get(boss, '/moderation/moderators')).json()) as any;
    expect(list.items).toEqual([]);
  });

  test('only the owner; never on the owner; unknown is 404; a bad reason is 400; nothing changes', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const mod = w.moderator('mod');
    const plain = w.login({ discordId: '4103', handle: 'plain' });
    const victim = w.login({ discordId: '4104', handle: 'victim' });
    const path = (id: string) => `/moderation/accounts/${id}/erase`;
    for (const who of [mod, plain, null])
      expect([401, 403]).toContain((await w.post(who, path(victim.userId), {})).status);
    expect((await w.post(boss, path(boss.userId), {})).status).toBe(403);
    expect((await w.post(boss, path('nobody'), {})).status).toBe(404);
    expect((await w.post(boss, path(victim.userId), { reason: 5 })).status).toBe(400);
    expect((await w.post(boss, path(victim.userId), { other: 1 })).status).toBe(400);
    expect(
      w.connection.db.select().from(users).where(eq(users.id, victim.userId)).get(),
    ).toMatchObject({ erasedAt: null, discordId: '4104' });
    expect(w.connection.db.select().from(moderationLog).all()).toEqual([]);
  });
});
