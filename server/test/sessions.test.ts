import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/app';
import { softDeleteAccount, banAccount } from '../src/accounts';
import { deriveKeys, sha256Hex } from '../src/crypto';
import type { Connection } from '../src/db';
import { sessions } from '../src/schema';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import {
  SESSION_LIFETIME_MS,
  endAllSessions,
  endSession,
  purgeExpiredSessions,
  startSession,
  useSession,
} from '../src/sessions';
import { NOW, TEST_AUTH, addUser, throwawayDatabase } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
const GAME = TEST_AUTH.gameOrigin;
const json = { 'Content-Type': 'application/json' };

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});
function database() {
  const connection = throwawayDatabase();
  open.push(connection);
  return connection;
}
/** An app whose clock the test moves. */
function appAt(connection: Connection, clock = { now: NOW }) {
  return { app: createApp(connection, { now: () => clock.now, auth: TEST_AUTH }), clock };
}
const cookie = (id: string) => ({ Cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` });
/** A call as the game makes it: the cookie, and the game's own origin (cross-origin fetches carry it). */
const fromGame = (id: string) => ({ ...cookie(id), Origin: GAME });
function count(connection: Connection) {
  return connection.db.select().from(sessions).all().length;
}

describe('a session in the database', () => {
  test('only the hash of the id is stored, never the id', () => {
    const c = database();
    const user = addUser(c);
    const { id, expiresAt } = startSession(c, user, true, NOW);
    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(expiresAt).toBe(NOW + 30 * DAY);
    const [row] = c.db.select().from(sessions).all();
    expect(row).toEqual({
      idHash: sha256Hex(id),
      userId: user,
      createdAt: NOW,
      lastSeenAt: NOW,
      expiresAt: NOW + 30 * DAY,
      twoStep: true,
    });
    // The id is nowhere in the database, in any table, as text.
    const dump = c.sqlite.serialize();
    expect(Buffer.from(dump).includes(id)).toBe(false);
  });

  test('every session gets another id', () => {
    const c = database();
    const user = addUser(c);
    const ids = new Set(Array.from({ length: 50 }, () => startSession(c, user, false, NOW).id));
    expect(ids.size).toBe(50);
  });

  test('a use moves the end 30 days on and keeps the time of the login and the flag', () => {
    const c = database();
    const user = addUser(c, { handle: 'Ada' });
    const { id } = startSession(c, user, true, NOW);
    const used = useSession(c, id, NOW + 10 * DAY)!;
    expect(used.account.id).toBe(user);
    expect(used).toMatchObject({ loggedInAt: NOW, twoStep: true, expiresAt: NOW + 40 * DAY });
    expect(c.db.select().from(sessions).get()).toMatchObject({
      createdAt: NOW,
      lastSeenAt: NOW + 10 * DAY,
      expiresAt: NOW + 40 * DAY,
    });
  });

  test('a session that is used keeps going with no hard upper limit; one that is not used ends', () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    // Used every 29 days for a year and a half.
    for (let day = 29; day <= 29 * 20; day += 29)
      expect(useSession(c, id, NOW + day * DAY)).not.toBeNull();
    const last = NOW + 29 * 20 * DAY;
    expect(useSession(c, id, last + SESSION_LIFETIME_MS - 1)).not.toBeNull();
    // Not used for 30 days: gone, and the row with it.
    const lastUse = last + SESSION_LIFETIME_MS - 1;
    expect(useSession(c, id, lastUse + SESSION_LIFETIME_MS)).toBeNull();
    expect(count(c)).toBe(0);
  });

  test('the very moment of the end is already the end', () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    expect(useSession(c, id, NOW + SESSION_LIFETIME_MS)).toBeNull();
  });

  test('unknown, malformed and look-alike ids are no session and make no error', () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    for (const bad of [
      '',
      'x',
      id.slice(1),
      id + 'A',
      id.replace(/./, '*'),
      id.toUpperCase(),
      `${id}\n`,
      "' or 1=1 --",
    ])
      expect(useSession(c, bad, NOW)).toBeNull();
    expect(count(c)).toBe(1);
  });

  test('a deleted account has no session, and its row is dropped', () => {
    const c = database();
    const user = addUser(c, { discordId: '100' });
    const { id } = startSession(c, user, false, NOW);
    // The deletion itself ends sessions; a row that is still there is refused all the same.
    c.sqlite.run('update users set deleted_at = 1, discord_id = null where id = ?', [user]);
    expect(useSession(c, id, NOW)).toBeNull();
    expect(count(c)).toBe(0);
  });

  test('ending one session leaves the others; ending all of an account leaves other accounts', () => {
    const c = database();
    const [a, b] = [addUser(c), addUser(c)];
    const one = startSession(c, a, false, NOW).id;
    const two = startSession(c, a, false, NOW).id;
    const other = startSession(c, b, false, NOW).id;
    expect(endSession(c, one)).toBe(true);
    expect(endSession(c, one)).toBe(false);
    expect(useSession(c, one, NOW)).toBeNull();
    expect(useSession(c, two, NOW)).not.toBeNull();
    expect(endAllSessions(c, a)).toBe(1);
    expect(useSession(c, two, NOW)).toBeNull();
    expect(useSession(c, other, NOW)).not.toBeNull();
    expect(endAllSessions(c, a)).toBe(0);
  });

  test('purging drops the ones that have run out and no others', () => {
    const c = database();
    const user = addUser(c);
    startSession(c, user, false, NOW);
    startSession(c, user, false, NOW + 20 * DAY);
    purgeExpiredSessions(c, NOW + 31 * DAY);
    expect(
      c.db
        .select()
        .from(sessions)
        .all()
        .map((s) => s.createdAt),
    ).toEqual([NOW + 20 * DAY]);
  });

  test('a soft delete ends the sessions too', () => {
    const c = database();
    const user = addUser(c, { discordId: '100', handle: 'Ada' });
    const { id } = startSession(c, user, false, NOW);
    softDeleteAccount(c, deriveKeys(TEST_AUTH.secret), user, NOW + 1);
    expect(useSession(c, id, NOW + 2)).toBeNull();
  });
});

describe('GET /me/account', () => {
  test('answers the account of the session and nothing about Discord', async () => {
    const c = database();
    const user = addUser(c, { handle: 'Ada', discordId: '100' });
    const { id } = startSession(c, user, true, NOW);
    const { app } = appAt(c);
    const response = await app.request('/me/account', { headers: cookie(id) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      account: {
        id: user,
        handle: 'Ada',
        createdAt: NOW,
        banned: false,
        role: 'player',
        grantedRole: 'player',
        powersPausedBecause: null,
        powersUntil: null,
        loggedInAt: NOW,
        twoStep: true,
      },
    });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  test('without a session, with a wrong one, or with a cookie of the wrong name it is 401', async () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    const { app } = appAt(c);
    for (const headers of [
      {},
      cookie('A'.repeat(43)),
      { Cookie: `soaptank_session=${id}` },
      { Cookie: `__Secure-soaptank_session=${id}` },
      { Cookie: `${SESSION_COOKIE_FULL_NAME}=` },
    ]) {
      const response = await app.request('/me/account', { headers });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'not_logged_in' });
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('set-cookie')).toBeNull();
    }
  });

  test('the cookie is sent again with every use: HttpOnly, Secure, Lax, this host only, 30 days', async () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    const { app } = appAt(c);
    const response = await app.request('/me/account', { headers: fromGame(id) });
    const set = response.headers.get('set-cookie')!;
    expect(set.startsWith(`${SESSION_COOKIE_FULL_NAME}=${id};`)).toBe(true);
    expect(set).toContain('Max-Age=2592000');
    expect(set).toContain('Path=/');
    expect(set).toContain('HttpOnly');
    expect(set).toContain('Secure');
    expect(set).toContain('SameSite=Lax');
    expect(set).not.toMatch(/Domain/i);
  });

  test('the session ends 30 days after its last use, as the cookie says', async () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    const { app, clock } = appAt(c);
    clock.now = NOW + 29 * DAY;
    expect((await app.request('/me/account', { headers: fromGame(id) })).status).toBe(200);
    clock.now = NOW + 58 * DAY;
    expect((await app.request('/me/account', { headers: fromGame(id) })).status).toBe(200);
    clock.now = NOW + 58 * DAY + SESSION_LIFETIME_MS;
    expect((await app.request('/me/account', { headers: fromGame(id) })).status).toBe(401);
  });

  test.each([
    ['no Origin (a link followed, a command line tool)', {}],
    ['a sibling host', { Origin: 'https://soaptank-pr-12.wijma.cloud' }],
    ['another site', { Origin: 'https://evil.example' }],
  ])(
    'a read with the cookie from %s is let through but extends nothing and sends no cookie',
    async (_name, extra) => {
      const c = database();
      const { id } = startSession(c, addUser(c), false, NOW);
      const { app, clock } = appAt(c);
      clock.now = NOW + 20 * DAY;
      for (const path of ['/me/account', '/me/nothing-here']) {
        const response = await app.request(path, { headers: { ...cookie(id), ...extra } });
        expect(response.status).toBe(path === '/me/account' ? 200 : 404);
        expect(response.headers.get('set-cookie')).toBeNull();
      }
      expect(c.db.select().from(sessions).get()).toMatchObject({
        lastSeenAt: NOW,
        expiresAt: NOW + 30 * DAY,
      });
    },
  );

  test('the game’s own call, even to an unknown path, is a use', async () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    const { app, clock } = appAt(c);
    clock.now = NOW + 20 * DAY;
    await app.request('/me/nothing-here', { headers: fromGame(id) });
    expect(c.db.select().from(sessions).get()!.expiresAt).toBe(NOW + 50 * DAY);
  });

  test('a change from another origin is refused before the session is looked at: nothing moves', async () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    const { app, clock } = appAt(c);
    clock.now = NOW + 20 * DAY;
    const response = await app.request('/me/anything', {
      method: 'POST',
      headers: { ...json, ...cookie(id), Origin: 'https://soaptank-pr-12.wijma.cloud' },
      body: '{}',
    });
    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(c.db.select().from(sessions).get()!.expiresAt).toBe(NOW + 30 * DAY);
  });

  test('a banned player still has the account and sees that they are banned', async () => {
    const c = database();
    const user = addUser(c, { discordId: '100' });
    banAccount(c, user, NOW);
    const { id } = startSession(c, user, false, NOW);
    const response = await appAt(c).app.request('/me/account', { headers: cookie(id) });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { account: { banned: boolean } }).account.banned).toBe(true);
  });

  test('a public read never looks at the session and never sets a cookie', async () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    const response = await appAt(c).app.request('/tanks?tier=1', { headers: cookie(id) });
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(c.db.select().from(sessions).get()!.lastSeenAt).toBe(NOW);
  });
});

describe('logging out', () => {
  const post = (path: string, id: string | null, origin: string | null = GAME) => ({
    path,
    init: {
      method: 'POST',
      headers: {
        ...json,
        ...(origin === null ? {} : { Origin: origin }),
        ...(id === null ? {} : cookie(id)),
      },
      body: '{}',
    },
  });

  test('POST /auth/logout ends this session, clears the cookie, and leaves the others', async () => {
    const c = database();
    const user = addUser(c);
    const mine = startSession(c, user, false, NOW).id;
    const elsewhere = startSession(c, user, false, NOW).id;
    const { app } = appAt(c);
    const request = post('/auth/logout', mine);
    const response = await app.request(request.path, request.init);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const set = response.headers.get('set-cookie')!;
    expect(set).toContain(`${SESSION_COOKIE_FULL_NAME}=;`);
    expect(set).toContain('Max-Age=0');
    expect(useSession(c, mine, NOW)).toBeNull();
    expect(useSession(c, elsewhere, NOW)).not.toBeNull();
    // The old cookie, sent again, is nobody.
    expect((await app.request('/me/account', { headers: cookie(mine) })).status).toBe(401);
  });

  test('POST /auth/logout-all ends every session of the account and no other', async () => {
    const c = database();
    const [a, b] = [addUser(c), addUser(c)];
    const mine = startSession(c, a, false, NOW).id;
    const elsewhere = startSession(c, a, false, NOW).id;
    const stranger = startSession(c, b, false, NOW).id;
    const { app } = appAt(c);
    const request = post('/auth/logout-all', mine);
    const response = await app.request(request.path, request.init);
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(useSession(c, mine, NOW)).toBeNull();
    expect(useSession(c, elsewhere, NOW)).toBeNull();
    expect(useSession(c, stranger, NOW)).not.toBeNull();
  });

  test.each(['/auth/logout', '/auth/logout-all'])(
    '%s answers the same with no session, with a stale one, and with a malformed one',
    async (path) => {
      const c = database();
      const { app } = appAt(c);
      for (const id of [null, 'A'.repeat(43), 'junk']) {
        const request = post(path, id);
        const response = await app.request(request.path, request.init);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true });
      }
    },
  );

  test.each(['/auth/logout', '/auth/logout-all'])(
    '%s from another origin, or with no origin, ends nothing',
    async (path) => {
      const c = database();
      const { id } = startSession(c, addUser(c), false, NOW);
      const { app } = appAt(c);
      for (const origin of ['https://soaptank-pr-12.wijma.cloud', 'https://evil.example', null]) {
        const request = post(path, id, origin);
        const response = await app.request(request.path, request.init);
        expect(response.status).toBe(403);
      }
      expect(useSession(c, id, NOW)).not.toBeNull();
    },
  );

  test('a banned player can log out', async () => {
    const c = database();
    const user = addUser(c, { discordId: '100' });
    banAccount(c, user, NOW);
    const { id } = startSession(c, user, false, NOW);
    const request = post('/auth/logout', id);
    expect((await appAt(c).app.request(request.path, request.init)).status).toBe(200);
    expect(useSession(c, id, NOW)).toBeNull();
  });

  test('a logout with a session does not extend it or send it again', async () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    const { app, clock } = appAt(c);
    clock.now = NOW + DAY;
    const request = post('/auth/logout-all', id);
    const response = await app.request(request.path, request.init);
    const setCookies = response.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);
    expect(setCookies[0]).toContain('Max-Age=0');
  });

  test('log out everywhere looks the session up without using it', async () => {
    const c = database();
    const user = addUser(c);
    const { id } = startSession(c, user, false, NOW);
    const other = startSession(c, addUser(c), false, NOW);
    const { app, clock } = appAt(c);
    clock.now = NOW + 5 * DAY;
    const request = post('/auth/logout-all', id);
    await app.request(request.path, request.init);
    // Only the account's own sessions are gone; the other account's session was never touched.
    expect(c.db.select().from(sessions).all()).toEqual([
      {
        idHash: sha256Hex(other.id),
        userId: expect.any(String),
        createdAt: NOW,
        lastSeenAt: NOW,
        expiresAt: NOW + 30 * DAY,
        twoStep: false,
      },
    ]);
    expect(useSession(c, id, NOW + 5 * DAY, false)).toBeNull();
  });
});

describe('the sessions table is the only place a login lives', () => {
  test('deleting the row is the whole logout', () => {
    const c = database();
    const { id } = startSession(c, addUser(c), false, NOW);
    c.db
      .delete(sessions)
      .where(eq(sessions.idHash, sha256Hex(id)))
      .run();
    expect(useSession(c, id, NOW)).toBeNull();
  });
});
