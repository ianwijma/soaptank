import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { banAccount, eraseAccount, softDeleteAccount } from '../src/accounts';
import {
  ADDRESS_LIMITS,
  AddressCounters,
  MAX_COUNTERS,
  addressKey,
} from '../src/auth/address-limit';
import { returnPathOf, returnUrl } from '../src/auth/return-path';
import { LOGIN_LIFETIME_MS } from '../src/auth/login-state';
import { createApp } from '../src/app';
import type { AuthConfig } from '../src/config';
import { deriveKeys, sha256Hex } from '../src/crypto';
import type { Connection } from '../src/db';
import { DISPLAY_NAME_KEY, LOGIN_COOKIE_FULL_NAME } from '../src/routes/discord';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { loginStates, sessions, users } from '../src/schema';
import { SESSION_LIFETIME_MS } from '../src/sessions';
import { Browser, FakeDiscord, type FakeUser } from './fake-discord';
import type { CachePurge } from '../src/purge';
import { NOW, TEST_AUTH, addTank, throwawayDatabase } from './helpers';

const GAME = TEST_AUTH.gameOrigin;
const API = TEST_AUTH.apiOrigin;
const keys = deriveKeys(TEST_AUTH.secret);
const ADA: FakeUser = {
  id: '1001',
  // A name no random id, hash or token can hold: it has a dot and a space, which neither hex nor
  // URL-safe base64 contains. A short name such as "ada" turns up in random hex about 1 run in 15.
  username: 'ada.lovelace',
  global_name: 'Ada Lovelace',
  mfa_enabled: true,
};

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

function setup(auth: AuthConfig | null = TEST_AUTH, extra: { purge?: CachePurge } = {}) {
  const connection = throwawayDatabase();
  open.push(connection);
  const discord = new FakeDiscord();
  const clock = { now: NOW };
  const app = createApp(connection, {
    now: () => clock.now,
    auth,
    discordFetch: discord.fetch,
    ...extra,
  });
  return { connection, discord, clock, app };
}
type World = ReturnType<typeof setup>;

/** A request from a browser at an address (the second argument of `fetch` in the program). */
function send(
  world: World,
  browser: Browser,
  path: string,
  address = '203.0.113.7',
  init: RequestInit = {},
) {
  return world.app.request(
    path,
    {
      ...init,
      headers: {
        ...(init.headers as object),
        ...(browser.cookie ? { Cookie: browser.cookie } : {}),
      },
    },
    { server: { requestIP: () => ({ address }) } },
  );
}

/** The player presses "log in": the game links here. */
async function start(world: World, browser: Browser, area?: string, address?: string) {
  const query = area === undefined ? '' : `?return=${encodeURIComponent(area)}`;
  const response = await send(world, browser, `/auth/discord/start${query}`, address);
  browser.take(response);
  return response;
}

/** Start, log in at Discord, come back. Returns the callback's response. */
async function login(world: World, browser: Browser, user: FakeUser, area?: string) {
  const started = await start(world, browser, area);
  expect(started.status).toBe(302);
  const authorize = started.headers.get('location')!;
  const state = new URL(authorize).searchParams.get('state')!;
  const code = world.discord.approve(user, authorize);
  const back = await send(world, browser, `/auth/discord/callback?code=${code}&state=${state}`);
  browser.take(back);
  return { back, state, code, authorize };
}

const rows = (c: Connection) => c.db.select().from(users).all();

describe('GET /auth/discord/start', () => {
  test('sends the player to Discord with exactly what the design says, and keeps the state hashed', async () => {
    const world = setup();
    const browser = new Browser();
    const response = await start(world, browser, '/editor');
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get('location')!);
    expect(location.origin + location.pathname).toBe('https://discord.com/oauth2/authorize');
    expect([...location.searchParams.keys()].sort()).toEqual([
      'client_id',
      'code_challenge',
      'code_challenge_method',
      'redirect_uri',
      'response_type',
      'scope',
      'state',
    ]);
    expect(location.searchParams.get('response_type')).toBe('code');
    expect(location.searchParams.get('scope')).toBe('identify');
    expect(location.searchParams.get('client_id')).toBe(TEST_AUTH.discordClientId);
    expect(location.searchParams.get('redirect_uri')).toBe(`${API}/auth/discord/callback`);
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    const state = location.searchParams.get('state')!;
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The same state is in the cookie of this browser, and only its hash in the database.
    expect(browser.get(LOGIN_COOKIE_FULL_NAME)).toBe(state);
    const [row] = world.connection.db.select().from(loginStates).all();
    expect(row).toMatchObject({
      stateHash: sha256Hex(state),
      returnPath: '/editor',
      createdAt: NOW,
      expiresAt: NOW + 10 * 60 * 1000,
    });
    expect(createHash('sha256').update(row!.codeVerifier).digest('base64url')).toBe(
      location.searchParams.get('code_challenge')!,
    );
    expect(Buffer.from(world.connection.sqlite.serialize()).includes(state)).toBe(false);
    // Nothing is cached.
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  test('the login cookie is HttpOnly, Secure, Lax, 10 minutes, this host only', async () => {
    const world = setup();
    const response = await start(world, new Browser());
    const set = response.headers.getSetCookie().find((c) => c.startsWith(LOGIN_COOKIE_FULL_NAME))!;
    expect(set).toContain('Max-Age=600');
    expect(set).toContain('Path=/');
    expect(set).toContain('HttpOnly');
    expect(set).toContain('Secure');
    expect(set).toContain('SameSite=Lax');
    expect(set).not.toMatch(/Domain/i);
  });

  test('every start has its own state and verifier', async () => {
    const world = setup();
    const states = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const response = await start(world, new Browser(), undefined, `10.0.0.${i}`);
      states.add(new URL(response.headers.get('location')!).searchParams.get('state')!);
    }
    expect(states.size).toBe(10);
    expect(
      new Set(
        world.connection.db
          .select()
          .from(loginStates)
          .all()
          .map((r) => r.codeVerifier),
      ).size,
    ).toBe(10);
  });

  test('a start drops the logins and sessions that have ended', async () => {
    const world = setup();
    await start(world, new Browser());
    world.connection.sqlite.run("insert into users (id, created_at) values ('u', 1)");
    world.connection.sqlite.run("insert into sessions values ('h', 'u', 1, 1, 2, 0)");
    world.clock.now = NOW + LOGIN_LIFETIME_MS + 1;
    await start(world, new Browser(), undefined, '10.0.0.2');
    expect(world.connection.db.select().from(loginStates).all()).toHaveLength(1);
    expect(world.connection.db.select().from(sessions).all()).toHaveLength(0);
  });
});

describe('the whole login, against a pretend Discord', () => {
  test('a new player: account, session, back to the game, the Discord name only in the redirect', async () => {
    const world = setup();
    const browser = new Browser();
    const logs: string[] = [];
    const spy = [console.log, console.error, console.warn, console.info];
    for (const name of ['log', 'error', 'warn', 'info'] as const)
      console[name] = (...args: unknown[]) => void logs.push(args.map(String).join(' '));
    let result;
    try {
      result = await login(world, browser, ADA, '/workshop/tank/abc');
    } finally {
      [console.log, console.error, console.warn, console.info] = spy;
    }
    const { back, code } = result;
    expect(back.status).toBe(302);
    const target = new URL(back.headers.get('location')!);
    expect(target.origin).toBe(GAME);
    expect(target.pathname).toBe('/workshop/tank/abc');
    expect(target.hash).toBe(`#${DISPLAY_NAME_KEY}=Ada%20Lovelace`);
    // An account with the Discord id and nothing else; a session that remembers the two-step flag.
    const [account] = rows(world.connection);
    expect(account).toMatchObject({
      discordId: '1001',
      handle: null,
      role: 'player',
      bannedAt: null,
      createdAt: NOW,
    });
    const [session] = world.connection.db.select().from(sessions).all();
    expect(session).toMatchObject({ userId: account!.id, createdAt: NOW, twoStep: true });
    // The session cookie works, the login cookie is gone, the state is used up.
    expect(browser.has(SESSION_COOKIE_FULL_NAME)).toBe(true);
    expect(browser.has(LOGIN_COOKIE_FULL_NAME)).toBe(false);
    expect(world.connection.db.select().from(loginStates).all()).toHaveLength(0);
    const me = await send(world, browser, '/me/account', undefined, { headers: { Origin: GAME } });
    expect(me.status).toBe(200);
    expect(((await me.json()) as { account: { id: string } }).account.id).toBe(account!.id);
    // Discord was asked exactly twice, server to server, with everything the design says.
    expect(world.discord.calls).toHaveLength(2);
    const [exchange, who] = world.discord.calls;
    expect(exchange).toMatchObject({ method: 'POST', url: 'https://discord.com/api/oauth2/token' });
    expect(exchange!.form).toMatchObject({
      grant_type: 'authorization_code',
      code,
      client_id: TEST_AUTH.discordClientId,
      client_secret: TEST_AUTH.discordClientSecret,
      redirect_uri: `${API}/auth/discord/callback`,
    });
    expect(exchange!.form.code_verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(who!.authorization).toMatch(/^Bearer /);
    // The Discord name, the token and the code are in no table, no dump and no log.
    const token = who!.authorization!.slice('Bearer '.length);
    const dump = Buffer.from(world.connection.sqlite.serialize());
    for (const secret of [
      ADA.global_name!,
      ADA.username,
      'Lovelace',
      token,
      code,
      TEST_AUTH.discordClientSecret,
    ])
      expect(dump.includes(secret), secret).toBe(false);
    expect(logs.join('\n')).not.toMatch(/Ada|ada\.lovelace|Lovelace|token|1001/);
  });

  test('the same Discord user again is the same account, with a new session each time', async () => {
    const world = setup();
    await login(world, new Browser(), ADA);
    await login(world, new Browser(), ADA);
    expect(rows(world.connection)).toHaveLength(1);
    expect(world.connection.db.select().from(sessions).all()).toHaveLength(2);
  });

  test('the two-step flag is the one Discord says at this login', async () => {
    const world = setup();
    await login(world, new Browser(), { ...ADA, mfa_enabled: false });
    await login(world, new Browser(), { ...ADA, mfa_enabled: true });
    await login(world, new Browser(), { id: '1002', username: 'bob' });
    const flags = world.connection.db
      .select()
      .from(sessions)
      .all()
      .map((s) => s.twoStep);
    expect(flags.sort()).toEqual([false, false, true]);
  });

  test('a person with no display name still logs in, and nothing is put in the address', async () => {
    const world = setup();
    const { back } = await login(world, new Browser(), {
      id: '1003',
      username: '',
      global_name: null,
    });
    expect(back.status).toBe(302);
    expect(new URL(back.headers.get('location')!).hash).toBe('');
  });

  test('the display name is cleaned: no control characters, at most 64 characters, encoded', async () => {
    const world = setup();
    const long = '\u0000x\n' + 'é'.repeat(100);
    const { back } = await login(world, new Browser(), {
      id: '1004',
      username: 'u',
      global_name: `  ${long} <b>&#`,
    });
    const hash = new URL(back.headers.get('location')!).hash;
    const name = decodeURIComponent(hash.slice(`#${DISPLAY_NAME_KEY}=`.length));
    expect(Array.from(name)).toHaveLength(64);
    expect(name).toBe('x' + 'é'.repeat(63));
    expect(hash).not.toContain('<');
  });

  test('the display name keeps joined emoji and drops direction overrides and private-use characters', async () => {
    const world = setup();
    const family = '\u{1F468}‍\u{1F469}‍\u{1F467}';
    const { back } = await login(world, new Browser(), {
      id: '1005',
      username: 'u',
      global_name: `a‮b⁦c${family}`,
    });
    const hash = new URL(back.headers.get('location')!).hash;
    expect(decodeURIComponent(hash.slice(`#${DISPLAY_NAME_KEY}=`.length))).toBe(`abc${family}`);
  });

  test('a soft-deleted person who logs in again gets the account, the name and the tanks back', async () => {
    const world = setup();
    await login(world, new Browser(), ADA);
    const [account] = rows(world.connection);
    world.connection.sqlite.run("update users set handle = 'Ada' where id = ?", [account!.id]);
    softDeleteAccount(world.connection, keys, account!.id, NOW + 1);
    expect(world.connection.db.select().from(sessions).all()).toHaveLength(0);
    const browser = new Browser();
    await login(world, browser, ADA);
    expect(rows(world.connection)).toHaveLength(1);
    expect(rows(world.connection)[0]).toMatchObject({
      id: account!.id,
      handle: 'Ada',
      deletedAt: null,
    });
  });

  test('a return forgets the cached addresses of the tanks (the name is back on them); a first login or a login of a live account does not', async () => {
    const purged: string[][] = [];
    const world = setup(TEST_AUTH, {
      purge: { purge: async (paths) => void purged.push([...paths]) },
    });
    await login(world, new Browser(), ADA);
    const [account] = rows(world.connection);
    const tank = addTank(world.connection, account!.id);
    expect(purged).toEqual([]);
    await login(world, new Browser(), ADA);
    expect(purged).toEqual([]);
    softDeleteAccount(world.connection, keys, account!.id, NOW + 1);
    await login(world, new Browser(), ADA);
    expect(purged).toEqual([
      [`/publishers/${account!.id}`, `/tanks/${tank}`, `/tanks/${tank}/versions/1`],
    ]);
    // A failed purge does not stop the login.
    const failing = setup(TEST_AUTH, {
      purge: {
        purge: async () => {
          throw new Error('down');
        },
      },
    });
    await login(failing, new Browser(), ADA);
    const [fresh] = rows(failing.connection);
    softDeleteAccount(failing.connection, keys, fresh!.id, NOW + 1);
    const quiet = console.error;
    console.error = () => {};
    try {
      expect((await login(failing, new Browser(), ADA)).back.status).toBe(302);
    } finally {
      console.error = quiet;
    }
  });

  test('a banned person can log in (they may browse, play, keep a library, log out); an erased ban starts a new account banned', async () => {
    const world = setup();
    await login(world, new Browser(), ADA);
    const [account] = rows(world.connection);
    banAccount(world.connection, account!.id, NOW);
    const browser = new Browser();
    expect((await login(world, browser, ADA)).back.status).toBe(302);
    eraseAccount(world.connection, keys, account!.id, NOW + 1);
    await login(world, new Browser(), ADA);
    const fresh = rows(world.connection).find((u) => u.id !== account!.id)!;
    expect(fresh.bannedAt).toBe(NOW);
  });

  test('a session from a login lasts 30 days from the last use', async () => {
    const world = setup();
    await login(world, new Browser(), ADA);
    expect(world.connection.db.select().from(sessions).get()!.expiresAt).toBe(
      NOW + SESSION_LIFETIME_MS,
    );
  });
});

describe('a forged or broken return is an error page and no session', () => {
  async function expectRefused(world: World, response: Response) {
    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(world.connection.db.select().from(sessions).all()).toHaveLength(0);
    expect(rows(world.connection)).toHaveLength(0);
    expect(world.discord.calls).toHaveLength(0);
    expect(
      response.headers.getSetCookie().some((c) => c.startsWith(SESSION_COOKIE_FULL_NAME)),
    ).toBe(false);
  }

  test('a state that is not the one in this browser’s cookie (login CSRF)', async () => {
    const world = setup();
    // The attacker starts a login in their own browser and gets a valid code and state...
    const attacker = new Browser();
    const started = await start(world, attacker);
    const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
    const code = world.discord.approve(ADA, started.headers.get('location')!);
    // ...and gets the victim's browser to open the callback. The victim has its own login cookie,
    // or none at all.
    for (const victim of [
      new Browser(),
      await (async () => {
        const b = new Browser();
        await start(world, b, undefined, '10.0.0.9');
        return b;
      })(),
    ]) {
      const response = await send(
        world,
        victim,
        `/auth/discord/callback?code=${code}&state=${state}`,
      );
      await expectRefused(world, response);
    }
    // The attacker's own login is still there to be used by the attacker only.
    expect(world.connection.db.select().from(loginStates).all().length).toBeGreaterThan(0);
  });

  test('no state, a wrong state, a state of the wrong shape, no cookie', async () => {
    const world = setup();
    const browser = new Browser();
    const started = await start(world, browser);
    const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
    for (const query of [
      '',
      'code=abc',
      `code=abc&state=${'A'.repeat(43)}`,
      `code=abc&state=${state.slice(1)}`,
      `code=abc&state=${state}x`,
      `code=abc&state=${state.toLowerCase()}`,
      'code=abc&state[]=x',
    ]) {
      const response = await send(world, browser, `/auth/discord/callback?${query}`);
      expect(response.status, query).toBe(400);
    }
    expect(world.discord.calls).toHaveLength(0);
    expect(rows(world.connection)).toHaveLength(0);
  });

  test('a state that matches the cookie but was never issued', async () => {
    const world = setup();
    const browser = new Browser();
    const forged = 'F'.repeat(43);
    browser.take(
      new Response(null, {
        headers: { 'Set-Cookie': `${LOGIN_COOKIE_FULL_NAME}=${forged}; Path=/` },
      }),
    );
    const response = await send(world, browser, `/auth/discord/callback?code=abc&state=${forged}`);
    await expectRefused(world, response);
  });

  test('a login that took more than 10 minutes', async () => {
    const world = setup();
    const browser = new Browser();
    const started = await start(world, browser);
    const authorize = started.headers.get('location')!;
    const state = new URL(authorize).searchParams.get('state')!;
    const code = world.discord.approve(ADA, authorize);
    world.clock.now = NOW + LOGIN_LIFETIME_MS;
    const response = await send(
      world,
      browser,
      `/auth/discord/callback?code=${code}&state=${state}`,
    );
    await expectRefused(world, response);
  });

  test('a state used once is used up: the same return, replayed, is refused', async () => {
    const world = setup();
    const browser = new Browser();
    const { state, code } = await login(world, browser, ADA);
    expect(world.connection.db.select().from(sessions).all()).toHaveLength(1);
    // The replay carries the same cookie (a browser that kept it) and the same address.
    const replayer = new Browser();
    replayer.take(
      new Response(null, {
        headers: { 'Set-Cookie': `${LOGIN_COOKIE_FULL_NAME}=${state}; Path=/` },
      }),
    );
    const again = await send(world, replayer, `/auth/discord/callback?code=${code}&state=${state}`);
    expect(again.status).toBe(400);
    expect(world.connection.db.select().from(sessions).all()).toHaveLength(1);
    expect(world.discord.calls).toHaveLength(2);
  });

  test('two callbacks racing on one state: one wins', async () => {
    const world = setup();
    const browser = new Browser();
    const started = await start(world, browser);
    const authorize = started.headers.get('location')!;
    const state = new URL(authorize).searchParams.get('state')!;
    const code = world.discord.approve(ADA, authorize);
    const url = `/auth/discord/callback?code=${code}&state=${state}`;
    const [one, two] = await Promise.all([send(world, browser, url), send(world, browser, url)]);
    expect([one.status, two.status].sort()).toEqual([302, 400]);
    expect(world.connection.db.select().from(sessions).all()).toHaveLength(1);
  });

  test('the player said no at Discord: no code comes back, and the login is over', async () => {
    const world = setup();
    const browser = new Browser();
    const started = await start(world, browser);
    const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
    const response = await send(
      world,
      browser,
      `/auth/discord/callback?error=access_denied&error_description=${encodeURIComponent('<script>alert(1)</script>')}&state=${state}`,
    );
    await expectRefused(world, response);
    expect(world.connection.db.select().from(loginStates).all()).toHaveLength(0);
    // The error page shows a fixed text and no value from the address.
    const text = await response.text();
    expect(text).not.toContain('script');
    expect(text).not.toContain('access_denied');
    expect(text).not.toContain(state);
    expect(text).toContain(GAME);
  });

  test.each(['', 'a b', 'x'.repeat(257), '<script>', '../../x', 'a&b=c'])(
    'a code of the wrong shape (%p) is refused without calling Discord',
    async (code) => {
      const world = setup();
      const browser = new Browser();
      const started = await start(world, browser);
      const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
      const response = await send(
        world,
        browser,
        `/auth/discord/callback?code=${encodeURIComponent(code)}&state=${state}`,
      );
      await expectRefused(world, response);
    },
  );

  test('the callback clears the login cookie whatever happens', async () => {
    const world = setup();
    const browser = new Browser();
    await start(world, browser);
    const response = await send(world, browser, '/auth/discord/callback?code=abc&state=nope');
    expect(
      response.headers
        .getSetCookie()
        .some((c) => c.startsWith(`${LOGIN_COOKIE_FULL_NAME}=;`) && c.includes('Max-Age=0')),
    ).toBe(true);
  });
});

describe('when Discord does not cooperate', () => {
  /** Runs one login whose Discord is set up by `rig`, and returns what the callback said. */
  async function failing(rig: (discord: FakeDiscord) => void, user: FakeUser = ADA) {
    const world = setup();
    rig(world.discord);
    const browser = new Browser();
    const silent = console.error;
    const logged: string[] = [];
    console.error = (...args: unknown[]) => void logged.push(args.map(String).join(' '));
    try {
      const { back, code, state } = await login(world, browser, user);
      return { world, back, logged, code, state, browser };
    } finally {
      console.error = silent;
    }
  }

  test.each([
    ['the code is refused', (d: FakeDiscord) => (d.failToken = { status: 400 })],
    [
      'Discord is down (500, no JSON)',
      (d: FakeDiscord) => (d.failToken = { status: 500, body: 'oops' }),
    ],
    ['the network fails', (d: FakeDiscord) => (d.throwOnToken = true)],
    ['the user read is refused', (d: FakeDiscord) => (d.failUser = { status: 401 })],
    ['Discord grants more than identify', (d: FakeDiscord) => (d.grantedScope = 'identify email')],
  ])(
    '%s: a fixed error page, no session, no account, nothing leaked in the log',
    async (_name, rig) => {
      const { world, back, logged, code, state } = await failing(rig);
      expect(back.status).toBe(502);
      expect(world.connection.db.select().from(sessions).all()).toHaveLength(0);
      expect(rows(world.connection)).toHaveLength(0);
      const text = await back.text();
      for (const value of [code, state, 'Ada']) expect(text).not.toContain(value);
      expect(logged.join('\n')).not.toMatch(
        new RegExp(`${code}|${state}|${TEST_AUTH.discordClientSecret}|Ada`),
      );
    },
  );

  test('a user id that is not digits is refused', async () => {
    const { back, world } = await failing(() => {}, { id: 'not-a-number', username: 'x' });
    expect(back.status).toBe(502);
    expect(rows(world.connection)).toHaveLength(0);
  });

  test('a login that failed at Discord is over: the same return cannot be tried again', async () => {
    const { world, state, code } = await failing((d) => (d.failToken = { status: 500 }));
    const retry = new Browser();
    retry.take(
      new Response(null, {
        headers: { 'Set-Cookie': `${LOGIN_COOKIE_FULL_NAME}=${state}; Path=/` },
      }),
    );
    const again = await send(world, retry, `/auth/discord/callback?code=${code}&state=${state}`);
    expect(again.status).toBe(400);
  });

  test('PKCE: a code made for another challenge is refused by Discord, and so no session', async () => {
    const world = setup();
    const browser = new Browser();
    const started = await start(world, browser);
    const state = new URL(started.headers.get('location')!).searchParams.get('state')!;
    // A code that was issued against a different login's challenge.
    const other = await start(world, new Browser(), undefined, '10.0.0.5');
    const code = world.discord.approve(ADA, other.headers.get('location')!);
    const silent = console.error;
    console.error = () => {};
    try {
      const response = await send(
        world,
        browser,
        `/auth/discord/callback?code=${code}&state=${state}`,
      );
      expect(response.status).toBe(502);
    } finally {
      console.error = silent;
    }
    expect(world.connection.db.select().from(sessions).all()).toHaveLength(0);
  });
});

describe('where the game is sent back to', () => {
  test.each([
    ['/', '/'],
    ['/editor', '/editor'],
    ['/library', '/library'],
    ['/arena', '/arena'],
    ['/workshop', '/workshop'],
    ['/workshop/tank/abc_DEF-123', '/workshop/tank/abc_DEF-123'],
    ['/moderation', '/moderation'],
    ['/moderation/', '/'],
    ['/MODERATION', '/'],
    [undefined, '/'],
    ['', '/'],
    ['editor', '/'],
    ['//evil.example', '/'],
    ['//evil.example/editor', '/'],
    ['https://evil.example/', '/'],
    ['https://soaptank.wijma.cloud/editor', '/'],
    ['/\\evil.example', '/'],
    ['\\\\evil.example', '/'],
    ['/@evil.example', '/'],
    ['/editor@evil.example', '/'],
    ['/editor/../../x', '/'],
    ['/editor/..', '/'],
    ['/%2e%2e/x', '/'],
    ['/editor%2f..%2f', '/'],
    ['/editor?next=https://evil.example', '/'],
    ['/editor#x', '/'],
    ['javascript:alert(1)', '/'],
    ['data:text/html,x', '/'],
    [' /editor', '/'],
    ['/editor ', '/'],
    ['/editor\n/x', '/'],
    ['/unknown', '/'],
    ['/EDITOR', '/'],
    ['/editor/', '/'],
    [`/workshop/${'a'.repeat(65)}`, '/'],
    ['/workshop/a/b/c/d/e', '/'],
    [`/workshop/${'a/'.repeat(100)}`, '/'],
  ])('return=%p goes to %p', (raw, expected) => {
    expect(returnPathOf(raw)).toBe(expected);
    // Whatever the path, the address built from it is on the game's origin.
    expect(new URL(returnUrl(GAME, returnPathOf(raw))).origin).toBe(GAME);
  });

  test('the address is built from the game origin and the path, with the fragment last', () => {
    expect(returnUrl(GAME, '/editor', 'a=b')).toBe(`${GAME}/editor#a=b`);
    expect(returnUrl(GAME, '/')).toBe(`${GAME}/`);
  });

  test('through the whole login, an evil return still ends on the game', async () => {
    const world = setup();
    const { back } = await login(world, new Browser(), ADA, '//evil.example/steal');
    const target = new URL(back.headers.get('location')!);
    expect(target.origin).toBe(GAME);
    expect(target.pathname).toBe('/');
  });
});

describe('the key an address is counted under', () => {
  test('IPv4 as it is, IPv4-mapped IPv6 as the IPv4 inside it', () => {
    expect(addressKey('203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });

  test('IPv6 is counted by its /64, however it is written', () => {
    const net = '2001:0db8:0000:0001::/64';
    expect(addressKey('2001:db8:0:1::1')).toBe(net);
    expect(addressKey('2001:db8:0:1:abcd:ef01:2345:6789')).toBe(net);
    expect(addressKey('2001:DB8:0:1:0:0:0:2')).toBe(net);
    expect(addressKey('2001:db8:0:2::1')).not.toBe(net);
  });

  test('something that does not parse is counted as written', () => {
    expect(addressKey('unknown')).toBe('unknown');
    expect(addressKey('1:2:3:4:5:6:7:8:9')).toBe('1:2:3:4:5:6:7:8:9');
  });

  test('two machines of one IPv6 network share one allowance', () => {
    const counters = new AddressCounters();
    const { limit } = ADDRESS_LIMITS.loginStart;
    for (let i = 0; i < limit; i++)
      expect(counters.hit('loginStart', `2001:db8:0:1::${i.toString(16)}`, NOW).allowed).toBe(true);
    expect(counters.hit('loginStart', '2001:db8:0:1:ffff::1', NOW).allowed).toBe(false);
    expect(counters.hit('loginStart', '2001:db8:0:2::1', NOW).allowed).toBe(true);
  });
});

describe('login starts per address, in memory only', () => {
  const { limit, windowMs } = ADDRESS_LIMITS.loginStart;

  test('past the limit an address gets 429 with Retry-After; another address does not', async () => {
    const world = setup();
    for (let i = 0; i < limit; i++)
      expect((await start(world, new Browser(), undefined, '198.51.100.1')).status).toBe(302);
    const refused = await start(world, new Browser(), undefined, '198.51.100.1');
    expect(refused.status).toBe(429);
    // A fixed page the player can read, with nothing from the request in it.
    expect(refused.headers.get('content-type')).toContain('text/html');
    expect(await refused.text()).toContain('The login did not work');
    expect(Number(refused.headers.get('retry-after'))).toBe(windowMs / 1000);
    expect(refused.headers.get('cache-control')).toBe('private, no-store');
    expect((await start(world, new Browser(), undefined, '198.51.100.2')).status).toBe(302);
    // A refused start made no login.
    expect(world.connection.db.select().from(loginStates).all()).toHaveLength(limit + 1);
  });

  test('a request that is not a page opening (an image, a script, a prefetch) is refused and not counted', async () => {
    const world = setup();
    for (const mode of ['no-cors', 'cors', 'same-origin', 'websocket']) {
      const response = await send(world, new Browser(), '/auth/discord/start', '198.51.100.9', {
        headers: { 'Sec-Fetch-Mode': mode },
      });
      expect(response.status).toBe(400);
      expect(response.headers.get('set-cookie')).toBeNull();
    }
    expect(world.connection.db.select().from(loginStates).all()).toHaveLength(0);
    // None of them used up the allowance of that address.
    for (let i = 0; i < limit; i++)
      expect((await start(world, new Browser(), undefined, '198.51.100.9')).status).toBe(302);
    // A page opening says `navigate`; an old client that says nothing is counted like anybody.
    const navigated = await send(world, new Browser(), '/auth/discord/start', '198.51.100.8', {
      headers: { 'Sec-Fetch-Mode': 'navigate' },
    });
    expect(navigated.status).toBe(302);
  });

  test('the allowance comes back when the window has passed', async () => {
    const world = setup();
    for (let i = 0; i < limit; i++) await start(world, new Browser(), undefined, '198.51.100.1');
    world.clock.now = NOW + windowMs - 1000;
    const refused = await start(world, new Browser(), undefined, '198.51.100.1');
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('1');
    world.clock.now = NOW + windowMs;
    expect((await start(world, new Browser(), undefined, '198.51.100.1')).status).toBe(302);
  });

  test('no address is written anywhere: not in the database, not in a log', async () => {
    const world = setup();
    const logs: string[] = [];
    const originals = [console.log, console.error, console.warn, console.info];
    for (const name of ['log', 'error', 'warn', 'info'] as const)
      console[name] = (...args: unknown[]) => void logs.push(args.map(String).join(' '));
    try {
      for (let i = 0; i < limit + 2; i++)
        await start(world, new Browser(), undefined, '198.51.100.77');
    } finally {
      [console.log, console.error, console.warn, console.info] = originals;
    }
    expect(Buffer.from(world.connection.sqlite.serialize()).includes('198.51.100.77')).toBe(false);
    expect(logs.join('\n')).not.toContain('198.51.100.77');
  });

  test('a restart (a new app) starts every count at zero', async () => {
    const world = setup();
    for (let i = 0; i < limit; i++) await start(world, new Browser(), undefined, '198.51.100.1');
    expect((await start(world, new Browser(), undefined, '198.51.100.1')).status).toBe(429);
    const restarted = createApp(world.connection, {
      now: () => NOW,
      auth: TEST_AUTH,
      discordFetch: world.discord.fetch,
    });
    const response = await restarted.request(
      '/auth/discord/start',
      {},
      { server: { requestIP: () => ({ address: '198.51.100.1' }) } },
    );
    expect(response.status).toBe(302);
  });

  test('behind Cloudflare the address is CF-Connecting-IP, and the header is ignored otherwise', async () => {
    const behind = { ...TEST_AUTH, behindCloudflare: true };
    const world = setup(behind);
    const asCloudflare = (ip: string) =>
      world.app.request(
        '/auth/discord/start',
        { headers: { 'CF-Connecting-IP': ip } },
        { server: { requestIP: () => ({ address: '10.42.0.1' }) } },
      );
    for (let i = 0; i < limit; i++) expect((await asCloudflare('203.0.113.1')).status).toBe(302);
    expect((await asCloudflare('203.0.113.1')).status).toBe(429);
    expect((await asCloudflare('203.0.113.2')).status).toBe(302);

    // Not behind Cloudflare: a forged header buys nothing, the connection's own address counts.
    const direct = setup();
    const withHeader = (ip: string) =>
      direct.app.request(
        '/auth/discord/start',
        { headers: { 'CF-Connecting-IP': ip } },
        { server: { requestIP: () => ({ address: '10.42.0.1' }) } },
      );
    for (let i = 0; i < limit; i++) expect((await withHeader(`203.0.113.${i}`)).status).toBe(302);
    expect((await withHeader('203.0.113.200')).status).toBe(429);
  });

  test('the counters are bounded: a flood from many addresses cannot grow the memory without end', () => {
    const counters = new AddressCounters();
    for (let i = 0; i < MAX_COUNTERS + 500; i++) counters.hit('loginStart', `a${i}`, NOW);
    expect(counters.size).toBeLessThanOrEqual(MAX_COUNTERS);
    // The newest address is still counted, the oldest was forgotten.
    expect(counters.hit('loginStart', `a${MAX_COUNTERS + 499}`, NOW).allowed).toBe(true);
  });

  test('the use-report limit has its own counter, apart from login starts', () => {
    const counters = new AddressCounters();
    for (let i = 0; i < ADDRESS_LIMITS.loginStart.limit; i++) counters.hit('loginStart', 'x', NOW);
    expect(counters.hit('loginStart', 'x', NOW).allowed).toBe(false);
    expect(counters.hit('useReport', 'x', NOW).allowed).toBe(true);
  });
});

describe('without a login configured', () => {
  test.each(['/auth/discord/start', '/auth/discord/callback?code=a&state=b'])(
    '%s answers 503',
    async (path) => {
      const world = setup(null);
      const response = await world.app.request(path);
      expect(response.status).toBe(503);
      expect(world.discord.calls).toHaveLength(0);
    },
  );
});

describe('what the login leaves in the database', () => {
  test('only the Discord id is kept of the player', async () => {
    const world = setup();
    await login(world, new Browser(), ADA);
    const [account] = world.connection.db
      .select()
      .from(users)
      .where(eq(users.discordId, '1001'))
      .all();
    expect(account).toBeDefined();
    const text = JSON.stringify([
      world.connection.db.select().from(users).all(),
      world.connection.db.select().from(sessions).all(),
      world.connection.db.select().from(loginStates).all(),
    ]);
    // Whole values only: random ids and hashes may contain "ada" by chance (hex digits do).
    expect(text).not.toMatch(/Lovelace|"ada"|"Ada"/i);
    expect(text).not.toContain('Ada Lovelace');
    const everything = Buffer.from(world.connection.sqlite.serialize()).toString('latin1');
    expect(everything).not.toContain('Lovelace');
  });
});
