import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { POWER_WINDOW_MS } from '../src/permissions';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { sessions } from '../src/schema';
import { startSession } from '../src/sessions';
import { NOW, TEST_AUTH, addUser, throwawayDatabase } from './helpers';

const GAME = TEST_AUTH.gameOrigin;
const OWNER_ID = TEST_AUTH.ownerDiscordId;

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const clock = { now: NOW };
  const app = createApp(connection, { now: () => clock.now, auth: TEST_AUTH });
  /** An account with a session; returns the account id and the cookie. */
  const login = (values: Parameters<typeof addUser>[1] = {}, twoStep = true) => {
    const userId = addUser(connection, values);
    const { id } = startSession(connection, userId, twoStep, NOW);
    return { userId, cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` };
  };
  /** A call as the game makes it: the cookie, the game's origin, a JSON body. */
  const endSessions = (as: { cookie: string } | null, targetId: string, extra = {}) =>
    app.request(`/moderation/accounts/${targetId}/end-sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: GAME,
        ...(as ? { Cookie: as.cookie } : {}),
        ...extra,
      },
      body: '{}',
    });
  const sessionsOf = (userId: string) =>
    connection.db
      .select()
      .from(sessions)
      .all()
      .filter((s) => s.userId === userId).length;
  return { connection, clock, app, login, endSessions, sessionsOf };
}

describe('POST /moderation/accounts/:id/end-sessions', () => {
  test('the owner ends every session of another account, and their own stay', async () => {
    const { login, endSessions, sessionsOf, connection, app } = world();
    const owner = login({ discordId: OWNER_ID });
    const player = login({ discordId: '1001' });
    startSession(connection, player.userId, false, NOW);
    startSession(connection, player.userId, true, NOW);
    expect(sessionsOf(player.userId)).toBe(3);

    const response = await endSessions(owner, player.userId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, ended: 3 });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(sessionsOf(player.userId)).toBe(0);
    expect(sessionsOf(owner.userId)).toBe(1);

    // The player's cookie is dead; the account itself is untouched.
    const after = await app.request('/me/account', { headers: { Cookie: player.cookie } });
    expect(after.status).toBe(401);
    const ownerAfter = await app.request('/me/account', { headers: { Cookie: owner.cookie } });
    expect(ownerAfter.status).toBe(200);
  });

  test('the owner may do it to a moderator, and to an account with no session (0 ended)', async () => {
    const { login, endSessions } = world();
    const owner = login({ discordId: OWNER_ID });
    const moderator = login({ discordId: '2', role: 'moderator' });
    expect(await (await endSessions(owner, moderator.userId)).json()).toEqual({
      ok: true,
      ended: 1,
    });
    expect(await (await endSessions(owner, moderator.userId)).json()).toEqual({
      ok: true,
      ended: 0,
    });
  });

  test("a banned account's sessions can be ended as well", async () => {
    const { login, endSessions, sessionsOf } = world();
    const owner = login({ discordId: OWNER_ID });
    const banned = login({ discordId: '3', bannedAt: NOW });
    expect((await endSessions(owner, banned.userId)).status).toBe(200);
    expect(sessionsOf(banned.userId)).toBe(0);
  });

  test('not the owner: a moderator, a player and a banned player are refused and nothing ends', async () => {
    const { login, endSessions, sessionsOf } = world();
    const target = login({ discordId: '10' });
    const moderator = login({ discordId: '11', role: 'moderator' });
    const player = login({ discordId: '12' });
    const banned = login({ discordId: '13', bannedAt: NOW });
    const stored = login({ discordId: '14', role: 'owner' });
    for (const [who, error] of [
      [moderator, 'forbidden'],
      [player, 'forbidden'],
      [banned, 'banned'],
      [stored, 'forbidden'],
    ] as const) {
      const response = await endSessions(who, target.userId);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error });
    }
    expect(sessionsOf(target.userId)).toBe(1);
  });

  test('no login: 401 and nothing ends', async () => {
    const { login, endSessions, sessionsOf } = world();
    const target = login({ discordId: '15' });
    const response = await endSessions(null, target.userId);
    expect(response.status).toBe(401);
    expect(sessionsOf(target.userId)).toBe(1);
  });

  test('the owner without two-step login is a player: refused, with the reason', async () => {
    const { login, endSessions, sessionsOf } = world();
    const target = login({ discordId: '16' });
    const owner = login({ discordId: OWNER_ID }, false);
    const refused = await endSessions(owner, target.userId);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'powers_paused', because: 'two_step_off' });
    expect(sessionsOf(target.userId)).toBe(1);
  });

  test("the owner's power ends 7 days after the login, to the millisecond", async () => {
    const { login, endSessions, sessionsOf, clock } = world();
    const owner = login({ discordId: OWNER_ID });
    const first = login({ discordId: '17' });
    const second = login({ discordId: '18' });
    clock.now = NOW + POWER_WINDOW_MS - 1;
    expect((await endSessions(owner, first.userId)).status).toBe(200);
    clock.now = NOW + POWER_WINDOW_MS;
    const late = await endSessions(owner, second.userId);
    expect(late.status).toBe(403);
    expect(await late.json()).toEqual({ error: 'powers_paused', because: 'login_too_old' });
    expect(sessionsOf(second.userId)).toBe(1);
  });

  test('not on the owner\'s own account (they have "log out everywhere")', async () => {
    const { login, endSessions, sessionsOf } = world();
    const owner = login({ discordId: OWNER_ID });
    const response = await endSessions(owner, owner.userId);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'forbidden' });
    expect(sessionsOf(owner.userId)).toBe(1);
  });

  test('an id that is no account, or no id at all, is 404', async () => {
    const { login, endSessions } = world();
    const owner = login({ discordId: OWNER_ID });
    // (A `..` is made part of the address by the client before it is sent, so it is no id here.)
    for (const id of ['no-such-account', 'a'.repeat(65), 'x%20y', 'x.y', '%2e%2e']) {
      const response = await endSessions(owner, id);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'not_found' });
    }
  });

  test('the guard of the private routes still applies: wrong origin, no origin, no JSON body', async () => {
    const { login, endSessions, sessionsOf, app } = world();
    const owner = login({ discordId: OWNER_ID });
    const target = login({ discordId: '20' });
    for (const [extra, status, error] of [
      [{ Origin: 'https://evil.example' }, 403, 'origin_not_allowed'],
      [{ Origin: 'https://soaptank-pr-1.wijma.cloud' }, 403, 'origin_not_allowed'],
      [{ 'Content-Type': 'text/plain' }, 415, 'json_only'],
    ] as const) {
      const response = await endSessions(owner, target.userId, extra);
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
    }
    // No Origin at all (a form post from a script, a command line tool).
    const bare = await app.request(`/moderation/accounts/${target.userId}/end-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: owner.cookie },
      body: '{}',
    });
    expect(bare.status).toBe(403);
    expect(await bare.json()).toEqual({ error: 'origin_not_allowed' });
    expect(sessionsOf(target.userId)).toBe(1);
  });

  test('a read of the address does nothing', async () => {
    const { login, sessionsOf, app } = world();
    const owner = login({ discordId: OWNER_ID });
    const target = login({ discordId: '21' });
    const response = await app.request(`/moderation/accounts/${target.userId}/end-sessions`, {
      headers: { Cookie: owner.cookie, Origin: GAME },
    });
    expect(response.status).toBe(404);
    expect(sessionsOf(target.userId)).toBe(1);
  });

  test('an address under /moderation/ that does not exist needs a login first, then is 404', async () => {
    const { login, app } = world();
    expect((await app.request('/moderation/nothing-here')).status).toBe(401);
    const player = login({ discordId: '22' });
    expect(
      (await app.request('/moderation/nothing-here', { headers: { Cookie: player.cookie } }))
        .status,
    ).toBe(404);
  });

  test('without a login configured the whole prefix is 503', async () => {
    const connection = throwawayDatabase();
    open.push(connection);
    const app = createApp(connection, { now: () => NOW, auth: null });
    const response = await app.request('/moderation/accounts/x/end-sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: GAME },
      body: '{}',
    });
    expect(response.status).toBe(503);
  });
});
