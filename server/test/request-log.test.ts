import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { setMonitoringForTests, type ErrorReport } from '../src/monitoring';
import { REQUEST_EVENT } from '../src/request-log';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { users } from '../src/schema';
import { startSession } from '../src/sessions';
import { Browser, FakeDiscord, type FakeUser } from './fake-discord';
import { NOW, TEST_AUTH, addUser, throwawayDatabase } from './helpers';

/**
 * The request log (docs/backend-security.md, section 9): "Logged per request: time, method, path,
 * status, duration, account id if logged in", and nothing else.
 */

const GAME = TEST_AUTH.gameOrigin;
const json = { 'Content-Type': 'application/json' };
/** What a request line holds, and nothing more. */
const BASE_FIELDS = ['durationMs', 'event', 'level', 'method', 'path', 'status', 'time'];

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function world() {
  const connection = throwawayDatabase();
  cleanups.push(() => connection.close());
  const raw: string[] = [];
  const reports: ErrorReport[] = [];
  cleanups.push(
    setMonitoringForTests({
      sink: { out: (line) => raw.push(line), err: (line) => raw.push(line) },
      reporter: { report: (report) => reports.push(report) },
    }),
  );
  const discord = new FakeDiscord();
  const app = createApp(connection, {
    now: () => NOW,
    auth: TEST_AUTH,
    discordFetch: discord.fetch,
  });
  return {
    app,
    connection,
    discord,
    raw,
    reports,
    /** The request lines written so far. */
    requests: () =>
      raw
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .filter((line) => line.event === REQUEST_EVENT),
  };
}
type World = ReturnType<typeof world>;

/** A logged-in account with a session, and the cookie of that session. */
function loggedIn(w: World, values: Partial<typeof users.$inferInsert> = {}) {
  const userId = addUser(w.connection, values);
  const { id } = startSession(w.connection, userId, true, NOW);
  return { userId, cookie: `${SESSION_COOKIE_FULL_NAME}=${id}`, sessionId: id };
}

describe('the request log: the fields', () => {
  test('an anonymous request: time, method, path, status and duration, and no account id', async () => {
    const w = world();
    const before = Date.now();
    expect((await w.app.request('/tanks')).status).toBe(200);
    const [line, ...more] = w.requests();
    expect(more).toEqual([]);
    expect(Object.keys(line!).sort()).toEqual(BASE_FIELDS);
    expect(line).toMatchObject({
      level: 'info',
      event: 'request',
      method: 'GET',
      path: '/tanks',
      status: 200,
    });
    expect(Date.parse(line!.time as string)).toBeGreaterThanOrEqual(before - 1000);
    expect(Number.isInteger(line!.durationMs)).toBe(true);
    expect(line!.durationMs as number).toBeGreaterThanOrEqual(0);
    expect(w.reports).toEqual([]);
  });

  test('a logged-in request carries the account id and no other field', async () => {
    const w = world();
    const { userId, cookie } = loggedIn(w);
    const response = await w.app.request('/me/account', {
      headers: { Cookie: cookie, Origin: GAME },
    });
    expect(response.status).toBe(200);
    const [line] = w.requests();
    expect(Object.keys(line!).sort()).toEqual([...BASE_FIELDS, 'accountId'].sort());
    expect(line).toMatchObject({
      method: 'GET',
      path: '/me/account',
      status: 200,
      accountId: userId,
    });
  });

  test('the account id is the internal id, whoever the account is (a banned one, a moderator)', async () => {
    const w = world();
    const moderator = loggedIn(w, { role: 'moderator' });
    const banned = loggedIn(w, { bannedAt: NOW });
    for (const who of [moderator, banned])
      await w.app.request('/me/account', { headers: { Cookie: who.cookie, Origin: GAME } });
    expect(w.requests().map((line) => line.accountId)).toEqual([moderator.userId, banned.userId]);
  });

  test('a refused request is logged with its status, and only a logged-in one has an account id', async () => {
    const w = world();
    const { userId, cookie } = loggedIn(w);
    // No login: 401, no account.
    expect((await w.app.request('/me/account')).status).toBe(401);
    // A login that is not a session (made-up cookie): the same.
    const fake = `${SESSION_COOKIE_FULL_NAME}=${'a'.repeat(43)}`;
    expect((await w.app.request('/me/account', { headers: { Cookie: fake } })).status).toBe(401);
    // Logged in, but not allowed (a player asks for the moderators' inbox): 403 with the account.
    const refused = await w.app.request('/moderation/reports', {
      headers: { Cookie: cookie, Origin: GAME },
    });
    expect(refused.status).toBe(403);
    expect(w.requests().map((line) => [line.status, line.accountId])).toEqual([
      [401, undefined],
      [401, undefined],
      [403, userId],
    ]);
  });

  test('a session that has run out is not a login: no account id', async () => {
    const w = world();
    const userId = addUser(w.connection);
    const { id } = startSession(w.connection, userId, true, NOW - 31 * 24 * 60 * 60 * 1000);
    const response = await w.app.request('/me/account', {
      headers: { Cookie: `${SESSION_COOKIE_FULL_NAME}=${id}`, Origin: GAME },
    });
    expect(response.status).toBe(401);
    expect(w.requests()[0]).not.toHaveProperty('accountId');
  });

  test('a public address never reads the session for the log: a cookie on it is not an account id', async () => {
    const w = world();
    const { cookie } = loggedIn(w);
    expect((await w.app.request('/tanks', { headers: { Cookie: cookie } })).status).toBe(200);
    expect(w.requests()[0]).not.toHaveProperty('accountId');
  });

  test('/healthz, an address that does not exist and a failure are logged like any request', async () => {
    const w = world();
    expect((await w.app.request('/healthz')).status).toBe(200);
    expect((await w.app.request('/nope', { method: 'POST' })).status).toBe(404);
    expect(w.requests().map((line) => [line.method, line.path, line.status])).toEqual([
      ['GET', '/healthz', 200],
      ['POST', '/nope', 404],
    ]);
    // A route that throws: the caller gets 500, the failure keeps its own error line, and the
    // request line says 500.
    const app = createApp(w.connection, { now: () => NOW, auth: TEST_AUTH });
    app.get('/boom', () => {
      throw new Error('inside');
    });
    expect((await app.request('/boom')).status).toBe(500);
    const requests = w.requests();
    expect(requests[requests.length - 1]).toMatchObject({ path: '/boom', status: 500 });
    expect(w.reports.map((report) => report.event)).toEqual(['request_failed']);
  });

  test('the duration is the time the answer took', async () => {
    const w = world();
    const app = createApp(w.connection, { now: () => NOW, auth: TEST_AUTH });
    app.get('/slow', async (c) => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      return c.text('late');
    });
    await app.request('/slow');
    expect(w.requests()[0]!.durationMs as number).toBeGreaterThanOrEqual(35);
  });

  test('a log that cannot be written does not fail the request', async () => {
    const w = world();
    cleanups.push(
      setMonitoringForTests({
        sink: {
          out: () => {
            throw new Error('disk full');
          },
          err: () => {},
        },
      }),
    );
    expect((await w.app.request('/tanks')).status).toBe(200);
  });
});

describe('the request log: the log in and log out requests', () => {
  const ADA: FakeUser = {
    id: '4242424242',
    username: 'ada.lovelace',
    global_name: 'Ada Lovelace',
    mfa_enabled: true,
  };

  test('the callback that logs in, a log out and a log out everywhere carry the account id', async () => {
    const w = world();
    const browser = new Browser();
    const started = await w.app.request('/auth/discord/start?return=/editor');
    browser.take(started);
    // The start of a login has no account yet.
    expect(w.requests()[0]).not.toHaveProperty('accountId');
    const authorize = started.headers.get('location')!;
    const state = new URL(authorize).searchParams.get('state')!;
    const code = w.discord.approve(ADA, authorize);
    const back = await w.app.request(`/auth/discord/callback?code=${code}&state=${state}`, {
      headers: { Cookie: browser.cookie },
    });
    expect(back.status).toBe(302);
    browser.take(back);
    const [account] = w.connection.db.select().from(users).all();
    const post = (path: string) =>
      w.app.request(path, {
        method: 'POST',
        headers: { ...json, Origin: GAME, Cookie: browser.cookie },
        body: '{}',
      });
    expect((await post('/auth/logout-all')).status).toBe(200);
    // The session is gone, so a second log out has no account to name.
    expect((await post('/auth/logout')).status).toBe(200);

    const lines = w.requests();
    expect(lines.map((line) => [line.path, line.status, line.accountId])).toEqual([
      ['/auth/discord/start', 302, undefined],
      ['/auth/discord/callback', 302, account!.id],
      ['/auth/logout-all', 200, account!.id],
      ['/auth/logout', 200, undefined],
    ]);
  });

  test('a log out that ends a live session names the account', async () => {
    const w = world();
    const { userId, cookie } = loggedIn(w);
    const response = await w.app.request('/auth/logout', {
      method: 'POST',
      headers: { ...json, Origin: GAME, Cookie: cookie },
      body: '{}',
    });
    expect(response.status).toBe(200);
    expect(w.requests()[0]).toMatchObject({ path: '/auth/logout', accountId: userId });
  });
});

describe('the request log: what must never be in it', () => {
  test('no query value, header, cookie, body, Discord id, name, token or address, and a whole login leaves none', async () => {
    const w = world();
    const SECRET_CODE = 'ST2.SENTINEL-TANK-CODE-0123';
    const SECRET_BODY = 'SENTINEL-BODY-NAME';
    const SECRET_HEADER = 'sentinel-header-value';
    const { userId, cookie, sessionId } = loggedIn(w, { discordId: '5151515151' });
    const address = { server: { requestIP: () => ({ address: '203.0.113.77' }) } };
    const headers = {
      ...json,
      Origin: GAME,
      Cookie: cookie,
      Authorization: `Bearer ${SECRET_HEADER}`,
      'CF-Connecting-IP': '198.51.100.88',
      'X-Forwarded-For': '192.0.2.99',
    };

    // A query that could hold a tank code, on a public address and a private one.
    await w.app.request(`/tanks?q=${SECRET_CODE}&publisher=${SECRET_BODY}`, { headers }, address);
    await w.app.request(`/exists?tanks=${SECRET_CODE}`, { headers }, address);
    await w.app.request(`/me/account?x=${SECRET_CODE}`, { headers }, address);
    // A body with a tank code.
    await w.app.request(
      '/me/library',
      { method: 'POST', headers, body: JSON.stringify({ name: SECRET_BODY, code: SECRET_CODE }) },
      address,
    );
    // A whole login, with its `code`, `state` and Discord's user.
    const browser = new Browser();
    const started = await w.app.request('/auth/discord/start', {}, address);
    browser.take(started);
    const authorize = started.headers.get('location')!;
    const state = new URL(authorize).searchParams.get('state')!;
    const challenge = new URL(authorize).searchParams.get('code_challenge')!;
    const code = w.discord.approve(
      {
        id: '6262626262',
        username: 'grace.hopper',
        global_name: 'Grace Hopper',
        mfa_enabled: true,
      },
      authorize,
    );
    const back = await w.app.request(
      `/auth/discord/callback?code=${code}&state=${state}`,
      { headers: { Cookie: browser.cookie } },
      address,
    );
    expect(back.status).toBe(302);
    browser.take(back);
    const sessionOfLogin = browser.get(SESSION_COOKIE_FULL_NAME)!;
    expect(sessionOfLogin).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const text = w.raw.join('\n');
    expect(w.requests().length).toBe(6);
    // Logged: the paths without their queries, and the internal id of the account.
    expect(w.requests().map((line) => line.path)).toEqual([
      '/tanks',
      '/exists',
      '/me/account',
      '/me/library',
      '/auth/discord/start',
      '/auth/discord/callback',
    ]);
    expect(text).toContain(userId);
    // Never logged.
    for (const forbidden of [
      SECRET_CODE,
      SECRET_BODY,
      SECRET_HEADER,
      sessionId,
      sessionOfLogin,
      browser.get('__Host-soaptank_login') ?? 'no-login-cookie',
      state,
      code,
      challenge,
      '5151515151',
      '6262626262',
      'grace.hopper',
      'Grace Hopper',
      '203.0.113.77',
      '198.51.100.88',
      '192.0.2.99',
      '?',
      'Authorization',
      'Cookie',
    ])
      expect(text).not.toContain(forbidden);
  });
});
