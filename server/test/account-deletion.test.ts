import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { moderationLog, sessions, tanks, users } from '../src/schema';
import { NOW, addTank, addUser } from './helpers';
import { OWNER_DISCORD_ID, closeWorldsAfterEach, moderationWorld } from './moderation-world';

/**
 * Deleting your own account (decision 73) and erasure on request by the owner (74, 82). What a
 * return gets back is in accounts.test.ts and discord-login.test.ts.
 */

closeWorldsAfterEach();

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
    expect(w.purged).toEqual([
      [`/publishers/${ann.userId}`, `/tanks/${tank}`, `/tanks/${tank}/versions/1`],
    ]);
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

  // Decision 220: the owner's account is never deleted from the game; a moderator is
  // un-appointed first.
  const deletedAt = (w: ReturnType<typeof moderationWorld>, id: string) =>
    w.connection.db.select().from(users).where(eq(users.id, id)).get()!.deletedAt;

  test('the owner is refused, and nothing changes', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const response = await w.post(boss, '/me/delete-account', {});
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'owner_cannot_delete',
      message: 'The owner account cannot be deleted from the game.',
    });
    expect(deletedAt(w, boss.userId)).toBeNull();
    // The session lives on and nothing was purged.
    expect(response.headers.get('set-cookie') ?? '').not.toMatch(/soaptank_session=;/);
    expect((await w.get(boss, '/me/account')).status).toBe(200);
    expect(w.purged).toEqual([]);
  });

  test('a moderator is refused until they are un-appointed, then may delete', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const mod = w.moderator('mod');
    const response = await w.post(mod, '/me/delete-account', {});
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: 'moderator_cannot_delete',
      message:
        'A moderator account cannot be deleted. Ask the owner to remove you as a moderator first.',
    });
    expect(deletedAt(w, mod.userId)).toBeNull();
    expect((await w.get(mod, '/me/account')).status).toBe(200);

    // Un-appointed (a former moderator is a plain player again): the same session may delete.
    expect(
      (await w.post(boss, `/moderation/accounts/${mod.userId}/remove-moderator`, {})).status,
    ).toBe(200);
    expect((await w.post(mod, '/me/delete-account', {})).status).toBe(200);
    expect(deletedAt(w, mod.userId)).toBe(NOW);
  });

  test('a moderator whose powers are paused or who is banned is still a moderator: refused', async () => {
    const w = moderationWorld();
    // Two-step login off: the powers are paused, the appointment stands.
    const old = w.login({ discordId: 'mod-old', handle: 'old', role: 'moderator' }, false);
    expect((await w.post(old, '/me/delete-account', {})).status).toBe(403);
    const banned = w.login({
      discordId: 'mod-banned',
      handle: 'banned-mod',
      role: 'moderator',
      bannedAt: NOW - 1,
    });
    expect((await w.post(banned, '/me/delete-account', {})).status).toBe(403);
    expect(deletedAt(w, old.userId)).toBeNull();
    expect(deletedAt(w, banned.userId)).toBeNull();
  });

  test('a plain player may delete', async () => {
    const w = moderationWorld();
    const ann = w.login({ discordId: '4010', handle: 'Ann' });
    expect((await w.post(ann, '/me/delete-account', {})).status).toBe(200);
    expect(deletedAt(w, ann.userId)).toBe(NOW);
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

describe('POST /moderation/accounts/find-by-discord-id', () => {
  const find = '/moderation/accounts/find-by-discord-id';

  test('the owner finds a live account by its Discord id and gets its internal id, nothing more', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const ann = w.login({ discordId: '4201', handle: 'Ann' });
    w.login({ discordId: '4202', handle: 'Bob' });
    const response = await w.post(boss, find, { discordId: '4201' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ id: ann.userId });
    // The id opens the account in the user view, and is the one the erase address takes.
    expect((await w.get(boss, `/moderation/users/${ann.userId}`)).status).toBe(200);
  });

  test('a soft-deleted account is found too, through the Discord id it kept', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const ann = w.login({ discordId: '4203', handle: 'Ann' });
    await w.post(ann, '/me/delete-account', {});
    expect(
      w.connection.db.select().from(users).where(eq(users.id, ann.userId)).get(),
    ).toMatchObject({ discordId: null, keptDiscordId: '4203' });
    expect(await (await w.post(boss, find, { discordId: '4203' })).json()).toEqual({
      id: ann.userId,
    });
    // The erasure then goes through the id that was found.
    expect((await w.post(boss, `/moderation/accounts/${ann.userId}/erase`, {})).status).toBe(200);
  });

  test('an erased account kept nothing to match: not found, by design', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const bad = w.login({ discordId: '4204', handle: 'Bad', bannedAt: NOW - 1 });
    await w.post(boss, `/moderation/accounts/${bad.userId}/erase`, {});
    const response = await w.post(boss, find, { discordId: '4204' });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
  });

  test('an unknown Discord id is 404', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    w.login({ discordId: '4205', handle: 'Ann' });
    expect(await (await w.post(boss, find, { discordId: '99999' })).json()).toEqual({
      error: 'not_found',
    });
    expect((await w.post(boss, find, { discordId: '99999' })).status).toBe(404);
  });

  test('a moderator, a player and nobody logged in are refused, and learn nothing', async () => {
    const w = moderationWorld();
    w.owner();
    const mod = w.moderator('mod');
    const plain = w.login({ discordId: '4206', handle: 'plain' });
    w.login({ discordId: '4207', handle: 'victim' });
    const refused = async (who: typeof mod | null, discordId: string) => {
      const response = await w.post(who, find, { discordId });
      const body = (await response.json()) as any;
      return { status: response.status, id: body.id };
    };
    // The same answer for an account that exists and one that does not.
    for (const discordId of ['4207', '99999']) {
      expect(await refused(mod, discordId)).toEqual({ status: 403, id: undefined });
      expect(await refused(plain, discordId)).toEqual({ status: 403, id: undefined });
      expect(await refused(null, discordId)).toEqual({ status: 401, id: undefined });
    }
  });

  test('the right is checked before the body is read; an owner whose powers are paused is refused', async () => {
    const w = moderationWorld();
    const mod = w.moderator('mod');
    const plain = w.login({ discordId: '4208', handle: 'plain' });
    for (const who of [mod, plain])
      expect((await w.post(who, find, { discordId: 'not digits' })).status).toBe(403);
    expect((await w.post(null, find, 'not json')).status).toBe(401);
    const paused = w.login({ discordId: OWNER_DISCORD_ID, handle: 'the-owner' }, false);
    w.login({ discordId: '4209', handle: 'Ann' });
    const response = await w.post(paused, find, { discordId: '4209' });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'powers_paused', because: 'two_step_off' });
  });

  test('a Discord id is at most 32 digits', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const long = w.login({ discordId: '7'.repeat(32), handle: 'Long' });
    expect(await (await w.post(boss, find, { discordId: '7'.repeat(32) })).json()).toEqual({
      id: long.userId,
    });
    expect((await w.post(boss, find, { discordId: '7'.repeat(33) })).status).toBe(400);
  });

  test('only a Discord id as a digit string is read; another field is refused; nothing is logged', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    for (const body of [{}, { discordId: 4201 }, { discordId: '' }, { discordId: 'abc' }])
      expect((await w.post(boss, find, body)).status).toBe(400);
    expect((await w.post(boss, find, { discordId: '4201', extra: 1 })).status).toBe(400);
    expect((await w.get(boss, find)).status).toBe(404);
    expect(w.connection.db.select().from(moderationLog).all()).toEqual([]);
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
      banDiscordId: null,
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
    expect(w.purged).toEqual([
      [`/publishers/${ann.userId}`, `/tanks/${tank}`, `/tanks/${tank}/versions/1`],
    ]);
    // Twice is 409, and writes nothing.
    expect((await w.post(boss, `/moderation/accounts/${ann.userId}/erase`, {})).status).toBe(409);
    expect(w.connection.db.select().from(moderationLog).all()).toHaveLength(1);
  });

  test('a live account is erased too: its sessions end; a banned one keeps its Discord id for the ban', async () => {
    const w = moderationWorld();
    const boss = w.owner();
    const bad = w.login({ discordId: '4102', handle: 'Bad', bannedAt: NOW - 1 });
    expect((await w.post(boss, `/moderation/accounts/${bad.userId}/erase`, {})).status).toBe(200);
    expect(
      w.connection.db.select().from(sessions).where(eq(sessions.userId, bad.userId)).all(),
    ).toEqual([]);
    expect(
      w.connection.db.select().from(users).where(eq(users.id, bad.userId)).get()!.banDiscordId,
    ).toBe('4102');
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
