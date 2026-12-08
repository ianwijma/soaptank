import { describe, expect, test } from 'bun:test';
import {
  ModerationAnswerError,
  doorOf,
  readAccount,
  type ModerationAccount,
} from '../src/game/core/moderation-api';
import { PAUSED, failureNotice } from '../src/game/core/moderation-text';
import {
  ModerationError,
  createModerationClient,
  type ModerationClient,
} from '../src/game/services/moderation-client';

const API = 'https://api.example';

/** What `GET /me/account` answers (`server/src/routes/me.ts`), with parts changed. */
const accountAnswer = (over: Record<string, unknown> = {}) => ({
  account: {
    id: 'acct-1',
    handle: 'mod_ripple',
    banned: false,
    role: 'moderator',
    grantedRole: 'moderator',
    powersPausedBecause: null,
    powersUntil: 9_000_000,
    loggedInAt: 1_000_000,
    twoStep: true,
    ...over,
  },
});

const account = (over: Partial<ModerationAccount> = {}): ModerationAccount => ({
  id: 'acct-1',
  handle: 'mod_ripple',
  banned: false,
  role: 'moderator',
  grantedRole: 'moderator',
  pausedBecause: null,
  powersUntil: 9_000_000,
  ...over,
});

describe('reading the account', () => {
  test('a good answer is read', () => {
    expect(readAccount(accountAnswer())).toEqual(account());
    expect(readAccount(accountAnswer({ handle: null }))).toEqual(account({ handle: null }));
  });

  test.each([
    ['not an object', 'x'],
    ['no account', {}],
    ['an unknown role', accountAnswer({ role: 'admin' })],
    ['an unknown granted role', accountAnswer({ grantedRole: 5 })],
    ['an unknown pause reason', accountAnswer({ powersPausedBecause: 'tired' })],
    ['a ban mark that is no flag', accountAnswer({ banned: 'no' })],
    ['an end that is no whole number', accountAnswer({ powersUntil: 1.5 })],
  ])('an answer with %s is refused', (_, answer) => {
    expect(() => readAccount(answer)).toThrow(ModerationAnswerError);
  });
});

describe('the door (decisions 71, 79, 83)', () => {
  test('moderators and the owner with their powers go in', () => {
    expect(doorOf(account())).toMatchObject({ door: 'allowed', role: 'moderator' });
    expect(doorOf(account({ role: 'owner', grantedRole: 'owner' }))).toMatchObject({
      door: 'allowed',
      role: 'owner',
    });
  });

  test('a player, a logged-in stranger, gets the plain message', () => {
    expect(doorOf(account({ role: 'player', grantedRole: 'player' }))).toEqual({
      door: 'not-for-you',
    });
  });

  test.each(['two_step_off', 'login_too_old'] as const)(
    'a moderator whose powers are paused (%s) is told why',
    (because) => {
      expect(
        doorOf(account({ role: 'player', grantedRole: 'moderator', pausedBecause: because })),
      ).toEqual({ door: 'paused', because });
      expect(
        doorOf(account({ role: 'player', grantedRole: 'owner', pausedBecause: because })),
      ).toEqual({ door: 'paused', because });
    },
  );

  test('a banned account is "not for you", whatever it was', () => {
    for (const grantedRole of ['player', 'moderator', 'owner'] as const)
      expect(
        doorOf(
          account({ banned: true, role: 'player', grantedRole, pausedBecause: 'login_too_old' }),
        ),
      ).toEqual({ door: 'not-for-you' });
  });

  test('both pauses have words of their own', () => {
    expect(PAUSED.two_step_off.body).toContain('two-step');
    expect(PAUSED.login_too_old.body).toContain('7 days');
  });

  test('every failure has a notice that says what to do', () => {
    for (const kind of [
      'off',
      'unreachable',
      'logged-out',
      'banned',
      'paused',
      'forbidden',
      'not-found',
      'conflict',
      'bad-request',
      'busy',
      'server',
      'bad-answer',
    ] as const) {
      const notice = failureNotice(kind);
      expect(notice.title.length).toBeGreaterThan(0);
      expect(notice.body.length).toBeGreaterThan(0);
    }
  });
});

// ---- The client ------------------------------------------------------------------------------

interface Seen {
  url: string;
  init: RequestInit;
}

/** A fake `fetch` that records what it was asked and answers with `answer`. */
function fakeFetch(answer: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    seen.push({ url: String(input), init });
    return answer(new URL(String(input)), init);
  }) as typeof fetch;
  return { seen, fetchFn };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const clientOf = (fetchFn: typeof fetch, extra: { timeoutMs?: number; maxBytes?: number } = {}) =>
  createModerationClient({ baseUrl: API, fetch: fetchFn, ...extra });

async function failure(client: ModerationClient, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (error instanceof ModerationError) return error;
    throw error;
  }
  throw new Error('expected a ModerationError');
}

describe('the moderation client', () => {
  test('a read carries the session cookie and nothing else', async () => {
    const { seen, fetchFn } = fakeFetch(() => json(accountAnswer()));
    const client = clientOf(fetchFn);
    expect(await client.account()).toEqual(account());
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe(`${API}/me/account`);
    expect(seen[0]!.init).toMatchObject({
      method: 'GET',
      credentials: 'include',
      mode: 'cors',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    // A read sends no body and no header of its own: it needs no preflight.
    expect(seen[0]!.init.body).toBeUndefined();
    expect(seen[0]!.init.headers).toBeUndefined();
  });

  test('a change is JSON, which is what makes the browser ask the server first', async () => {
    const { seen, fetchFn } = fakeFetch(() => json({ ok: true }));
    const client = clientOf(fetchFn);
    await client.call('POST', '/moderation/tanks/t1/remove', (a) => a, { reason: 'copied' });
    expect(seen[0]!.init.method).toBe('POST');
    expect(seen[0]!.init.credentials).toBe('include');
    expect(seen[0]!.init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(seen[0]!.init.body).toBe('{"reason":"copied"}');
  });

  test('the login address names this page as the way back', () => {
    const client = clientOf(fakeFetch(() => json({})).fetchFn);
    expect(client.loginUrl()).toBe(`${API}/auth/discord/start?return=%2Fmoderation`);
    expect(createModerationClient({ baseUrl: null }).loginUrl()).toBeNull();
    expect(createModerationClient({ baseUrl: 'ftp://x' }).loginUrl()).toBeNull();
  });

  test.each([
    [401, { error: 'not_logged_in' }, 'logged-out'],
    [403, { error: 'banned' }, 'banned'],
    [403, { error: 'forbidden' }, 'forbidden'],
    [404, { error: 'not_found' }, 'not-found'],
    [409, { error: 'already_banned' }, 'conflict'],
    [400, { error: 'reason_needed' }, 'bad-request'],
    [415, { error: 'json_only' }, 'bad-request'],
    [429, {}, 'busy'],
    [500, {}, 'server'],
    [503, { error: 'login_unavailable' }, 'off'],
    [503, {}, 'server'],
  ] as const)('a %p answer %p is "%s"', async (status, body, kind) => {
    const client = clientOf(fakeFetch(() => json(body, status)).fetchFn);
    const error = await failure(client, () => client.account());
    expect(error.kind).toBe(kind);
    expect(error.code).toBe('error' in body ? body.error : null);
  });

  test('a paused account is told why, and only a known reason counts', async () => {
    for (const because of ['two_step_off', 'login_too_old'] as const) {
      const client = clientOf(
        fakeFetch(() => json({ error: 'powers_paused', because }, 403)).fetchFn,
      );
      const error = await failure(client, () => client.account());
      expect(error.kind).toBe('paused');
      expect(error.because).toBe(because);
      expect(error.losesAccess).toBe(true);
    }
    const odd = clientOf(
      fakeFetch(() => json({ error: 'powers_paused', because: 'sleepy' }, 403)).fetchFn,
    );
    expect((await failure(odd, () => odd.account())).because).toBeNull();
  });

  test('losing access is a login that ended, paused powers or a ban, and nothing else', async () => {
    const lose = new Map<number, boolean>([
      [401, true],
      [404, false],
      [409, false],
      [500, false],
    ]);
    for (const [status, loses] of lose) {
      const client = clientOf(fakeFetch(() => json({}, status)).fetchFn);
      expect((await failure(client, () => client.account())).losesAccess).toBe(loses);
    }
    const plain403 = clientOf(fakeFetch(() => json({ error: 'forbidden' }, 403)).fetchFn);
    expect((await failure(plain403, () => plain403.account())).losesAccess).toBe(false);
  });

  test('an error body that is not JSON is still the right kind', async () => {
    const client = clientOf(fakeFetch(() => new Response('<html>', { status: 403 })).fetchFn);
    const error = await failure(client, () => client.account());
    expect(error.kind).toBe('forbidden');
    expect(error.code).toBeNull();
  });

  test('a good status with an answer that cannot be read is a bad answer', async () => {
    const text = clientOf(fakeFetch(() => new Response('nope', { status: 200 })).fetchFn);
    expect((await failure(text, () => text.account())).kind).toBe('bad-answer');
    const shape = clientOf(fakeFetch(() => json({ account: { id: 1 } })).fetchFn);
    expect((await failure(shape, () => shape.account())).kind).toBe('bad-answer');
  });

  test('an answer past the size limit is refused, declared or not', async () => {
    const big = 'x'.repeat(200);
    const declared = clientOf(
      fakeFetch(
        () => new Response(big, { status: 200, headers: { 'content-length': String(big.length) } }),
      ).fetchFn,
      { maxBytes: 100 },
    );
    expect((await failure(declared, () => declared.account())).kind).toBe('bad-answer');
    const undeclared = clientOf(fakeFetch(() => new Response(big, { status: 200 })).fetchFn, {
      maxBytes: 100,
    });
    expect((await failure(undeclared, () => undeclared.account())).kind).toBe('bad-answer');
  });

  test('no network, a throwing fetch and a late answer are all "unreachable"', async () => {
    const refused = clientOf((async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch);
    expect((await failure(refused, () => refused.account())).kind).toBe('unreachable');
    const never = clientOf((() => new Promise(() => {})) as unknown as typeof fetch, {
      timeoutMs: 20,
    });
    expect((await failure(never, () => never.account())).kind).toBe('unreachable');
  });

  test('with no server configured nothing is sent', async () => {
    const { seen, fetchFn } = fakeFetch(() => json({}));
    const client = createModerationClient({ baseUrl: '', fetch: fetchFn });
    expect((await failure(client, () => client.account())).kind).toBe('off');
    expect(seen).toHaveLength(0);
  });
});
