import { describe, expect, test } from 'bun:test';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import {
  APPEAL_URL,
  AccountAnswerError,
  readAccount,
  readLibrary,
} from '../src/game/core/account-api';
import {
  AccountError,
  createAccountClient,
  type AccountFailure,
} from '../src/game/services/account-client';

const API = 'https://api.example';
const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({ enemy: true, player: true, parts: [part(1003), part(2001, 500)] });

const account = (over: Record<string, unknown> = {}) => ({
  id: 'acc_1',
  handle: null,
  createdAt: 1000,
  banned: false,
  role: 'player',
  grantedRole: 'player',
  powersPausedBecause: null,
  powersUntil: null,
  loggedInAt: 1000,
  twoStep: true,
  ...over,
});
const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });

interface Call {
  url: string;
  init: RequestInit;
}
function server(answer: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return answer(new URL(String(input)), init ?? {});
  }) as typeof fetch;
  return { calls, fetcher, client: createAccountClient({ baseUrl: API, fetch: fetcher }) };
}

async function failure(promise: Promise<unknown>): Promise<AccountError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AccountError);
    return error as AccountError;
  }
  throw new Error('It did not fail.');
}

describe('reading what the account routes say', () => {
  test('the account: shape is checked, an appeal link only for a banned account and only https', () => {
    expect(readAccount({ account: account() })).toEqual({
      id: 'acc_1',
      handle: null,
      createdAt: 1000,
      banned: false,
      appealUrl: null,
      role: 'player',
    });
    expect(
      readAccount({
        account: account({ banned: true, appealUrl: 'https://discord.gg/x', handle: 'ann' }),
      }),
    ).toMatchObject({ banned: true, appealUrl: 'https://discord.gg/x', handle: 'ann' });
    // Not banned: an appeal link means nothing. Banned with no link or an unsafe one: the default.
    expect(readAccount({ account: account({ appealUrl: 'https://discord.gg/x' }) }).appealUrl).toBe(
      null,
    );
    expect(APPEAL_URL).toBe('https://discord.gg/TVqJdFJNE9');
    expect(readAccount({ account: account({ banned: true }) }).appealUrl).toBe(APPEAL_URL);
    for (const bad of [
      'javascript:alert(1)',
      'http://discord.gg/x',
      'https://u:p@discord.gg/x',
      // Only a Discord invite: another host, a look-alike, a sub-host or a port is not one.
      'https://evil.example/x',
      'https://discord.gg.evil.example/x',
      'https://evildiscord.gg/x',
      'https://cdn.discord.gg/x',
      'https://discord.gg:8443/x',
      42,
    ])
      expect(readAccount({ account: account({ banned: true, appealUrl: bad }) }).appealUrl).toBe(
        APPEAL_URL,
      );
  });

  test('a wrong shape is refused whole', () => {
    for (const bad of [
      null,
      {},
      { account: null },
      { account: account({ id: '' }) },
      { account: account({ id: 'a b' }) },
      { account: account({ banned: 'no' }) },
      { account: account({ role: 'admin' }) },
      { account: account({ createdAt: -1 }) },
      { account: account({ handle: 5 }) },
    ])
      expect(() => readAccount(bad)).toThrow(AccountAnswerError);
  });

  test('the library: every tank is checked', () => {
    const tank = { id: 'L_1', name: 'Pops', code: CODE, createdAt: 5 };
    expect(readLibrary({ tanks: [tank] })).toEqual([tank]);
    for (const bad of [
      {},
      { tanks: 'x' },
      { tanks: [{ ...tank, name: '' }] },
      { tanks: [{ ...tank, id: 'a/b' }] },
      { tanks: [{ ...tank, code: 5 }] },
    ])
      expect(() => readLibrary(bad)).toThrow(AccountAnswerError);
  });

  test('the library: the kept mark (decisions 208, 210) is read when whole, and otherwise left out', () => {
    const tank = { id: 'L_1', name: 'Pops', code: CODE, createdAt: 5 };
    const kept = { maker: 'Maker', build: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' };
    expect(readLibrary({ tanks: [{ ...tank, kept }] })).toEqual([{ ...tank, kept }]);
    // A mark the game cannot read is no mark; the tank itself is not in doubt.
    for (const bad of [
      null,
      'Maker',
      {},
      { maker: '', build: kept.build },
      { maker: 5, build: kept.build },
      { maker: 'Maker', build: 'nope' },
      { maker: 'Maker', build: kept.build.toUpperCase() },
    ])
      expect(readLibrary({ tanks: [{ ...tank, kept: bad }] })).toEqual([tank]);
  });
});

describe('the account client', () => {
  test('me() sends the cookie, no custom header, and reads the account', async () => {
    const s = server(() => json({ account: account({ handle: 'ann' }) }));
    expect(await s.client.me()).toMatchObject({ id: 'acc_1', handle: 'ann' });
    const [call] = s.calls;
    expect(call!.url).toBe(`${API}/me/account`);
    expect(call!.init).toMatchObject({ method: 'GET', credentials: 'include', mode: 'cors' });
    expect(call!.init.headers).toBeUndefined();
  });

  test('me() is null for nobody logged in, and an error for anything else', async () => {
    expect(await server(() => json({ error: 'not_logged_in' }, { status: 401 })).client.me()).toBe(
      null,
    );
    const down = server(() => json({ error: 'internal' }, { status: 500 }));
    expect((await failure(down.client.me())).kind).toBe('server');
  });

  test('a change carries the JSON type even with no body (the server asks for it)', async () => {
    const s = server(() => json({ ok: true }));
    await s.client.logout();
    await s.client.deleteAccount();
    await s.client.library.remove('abc');
    expect(s.calls.map((c) => [c.init.method, new URL(c.url).pathname])).toEqual([
      ['POST', '/auth/logout'],
      ['POST', '/me/delete-account'],
      ['DELETE', '/me/library/abc'],
    ]);
    for (const call of s.calls)
      expect(call.init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(s.calls[0]!.init.body).toBe('{}');
    expect(s.calls[2]!.init.body).toBeUndefined();
  });

  test('the library: list, add, remove', async () => {
    const tank = { id: 'L_1', name: 'Pops', code: CODE, createdAt: 5 };
    const s = server((url, init) =>
      init.method === 'POST'
        ? json(tank, { status: 201 })
        : json(url.pathname === '/me/library' ? { tanks: [tank] } : { ok: true }),
    );
    expect(await s.client.library.list()).toEqual([tank]);
    expect(await s.client.library.add({ name: 'Pops', code: CODE })).toEqual(tank);
    expect(s.calls[1]!.init.body).toBe(JSON.stringify({ name: 'Pops', code: CODE }));
    // The kept mark goes up with the tank (decisions 208, 210).
    const kept = { maker: 'Maker', build: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' };
    await s.client.library.add({ name: 'Pops', code: CODE, kept });
    expect(s.calls[2]!.init.body).toBe(JSON.stringify({ name: 'Pops', code: CODE, kept }));
    await s.client.library.remove('L_1');
  });

  test('a library id that is not an id never makes a request', async () => {
    const s = server(() => json({}));
    expect((await failure(s.client.library.remove('../me/account'))).kind).toBe('refused');
    expect(s.calls).toEqual([]);
  });

  test('the server words reach the caller: refusal, ban, daily cap', async () => {
    const refused = server(() =>
      json(
        { error: 'bad_name', field: 'name', message: 'This name is not allowed.' },
        { status: 400 },
      ),
    );
    const error = await failure(refused.client.request('POST', '/me/tanks', {}));
    expect(error).toMatchObject({
      kind: 'refused',
      status: 400,
      code: 'bad_name',
      field: 'name',
      message: 'This name is not allowed.',
    });
    const banned = server(() => json({ error: 'banned' }, { status: 403 }));
    expect((await failure(banned.client.request('POST', '/me/tanks', {}))).kind).toBe('banned');
    const capped = server(() =>
      json(
        { error: 'daily_cap', message: 'Try again tomorrow.', retryAfterSeconds: 90 },
        { status: 429, headers: { 'Retry-After': '90', 'Content-Type': 'application/json' } },
      ),
    );
    expect(await failure(capped.client.request('POST', '/me/tanks', {}))).toMatchObject({
      kind: 'refused',
      code: 'daily_cap',
      message: 'Try again tomorrow.',
      retryAfterSeconds: 90,
    });
  });

  test('a server message that is not plain text of a sensible size is not shown', async () => {
    const s = server(() =>
      json({ error: 'x', message: '<b>hi</b>\u0000'.repeat(100) }, { status: 400 }),
    );
    expect((await failure(s.client.request('POST', '/me/tanks', {}))).message).toBe(
      'The workshop refused the request.',
    );
  });

  test('it fails in one way whatever goes wrong', async () => {
    const cases: [string, () => Response | Promise<Response>, AccountFailure][] = [
      ['a network error', () => Promise.reject(new TypeError('offline')), 'unreachable'],
      ['not JSON', () => new Response('<html>', { status: 200 }), 'bad-answer'],
      ['a wrong shape', () => json({ nope: 1 }), 'bad-answer'],
      ['a busy server', () => json({}, { status: 429 }), 'server'],
    ];
    for (const [, answer, kind] of cases) {
      const s = server(answer);
      expect((await failure(s.client.me())).kind).toBe(kind);
    }
    const off = createAccountClient({ baseUrl: null });
    expect((await failure(off.me())).kind).toBe('off');
    expect(off.loginUrl('/')).toBe(null);
  });

  test('it never hangs: a call ends within the time limit', async () => {
    const hang = createAccountClient({
      baseUrl: API,
      timeoutMs: 20,
      fetch: (() => new Promise(() => {})) as unknown as typeof fetch,
    });
    expect((await failure(hang.me())).kind).toBe('unreachable');
  });

  test('an answer over the size limit is refused', async () => {
    const big = createAccountClient({
      baseUrl: API,
      maxBytes: 50,
      fetch: (async () =>
        json({ account: account(), pad: 'x'.repeat(200) })) as unknown as typeof fetch,
    });
    expect((await failure(big.me())).kind).toBe('bad-answer');
  });

  test('the login address is the API start address with the area to return to', () => {
    const client = createAccountClient({ baseUrl: `${API}/` });
    expect(client.loginUrl('/workshop/tank/abc')).toBe(
      `${API}/auth/discord/start?return=%2Fworkshop%2Ftank%2Fabc`,
    );
  });
});
