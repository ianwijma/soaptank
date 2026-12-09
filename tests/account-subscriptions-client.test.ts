import { describe, expect, test } from 'bun:test';
import {
  AccountAnswerError,
  readSubscription,
  readSubscriptions,
} from '../src/game/core/account-api';
import { AccountError, createAccountClient } from '../src/game/services/account-client';

/** The game's way to the account's subscriptions (decision 185): the answers are checked, the three calls are made as the server asks. */

const API = 'https://api.example';
const held = { id: 'abc_1', version: 2, seenVersion: 3, pack: '2026-12-04', changedAt: 5 };
const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });

function server(answer: (url: URL, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return answer(new URL(String(input)), init ?? {});
  }) as typeof fetch;
  return { calls, client: createAccountClient({ baseUrl: API, fetch: fetcher }) };
}

describe('reading what the subscription routes say', () => {
  test('every subscription is checked', () => {
    expect(readSubscriptions({ subscriptions: [held, { ...held, id: 'b', pack: null }] })).toEqual([
      held,
      { ...held, id: 'b', pack: null },
    ]);
    expect(readSubscription(held)).toEqual(held);
    for (const bad of [
      {},
      { subscriptions: 'x' },
      { subscriptions: [{ ...held, id: 'a/b' }] },
      { subscriptions: [{ ...held, version: 0 }] },
      { subscriptions: [{ ...held, version: 1.5 }] },
      { subscriptions: [{ ...held, seenVersion: 1 }] },
      { subscriptions: [{ ...held, pack: 'Friday' }] },
      { subscriptions: [{ ...held, pack: undefined }] },
      { subscriptions: [{ ...held, changedAt: -1 }] },
    ])
      expect(() => readSubscriptions(bad)).toThrow(AccountAnswerError);
  });
});

describe('the account client, subscriptions', () => {
  test('list, put and remove go to the addresses the server has, as JSON, with the cookie', async () => {
    const s = server((url, init) =>
      init.method === 'DELETE'
        ? json({ ok: true })
        : json(url.pathname === '/me/subscriptions' ? { subscriptions: [held] } : held),
    );
    expect(await s.client.subscriptions.list()).toEqual([held]);
    const state = { version: 2, seenVersion: 3, pack: '2026-12-04' };
    expect(await s.client.subscriptions.put('abc_1', state)).toEqual(held);
    await s.client.subscriptions.remove('abc_1');
    expect(s.calls.map((c) => [c.init.method, new URL(c.url).pathname])).toEqual([
      ['GET', '/me/subscriptions'],
      ['PUT', '/me/subscriptions/abc_1'],
      ['DELETE', '/me/subscriptions/abc_1'],
    ]);
    expect(s.calls[1]!.init.body).toBe(JSON.stringify(state));
    for (const call of s.calls) expect(call.init.credentials).toBe('include');
    for (const call of s.calls.slice(1))
      expect(call.init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  test('an id that is not a tank id never makes a request', async () => {
    const s = server(() => json({}));
    for (const id of ['../me/account', 'a b', '']) {
      await expect(
        s.client.subscriptions.put(id, { version: 1, seenVersion: 1, pack: null }),
      ).rejects.toBeInstanceOf(AccountError);
      await expect(s.client.subscriptions.remove(id)).rejects.toBeInstanceOf(AccountError);
    }
    expect(s.calls).toEqual([]);
  });

  test('the server words reach the sync: no such tank is a 404, a full account says its code', async () => {
    const missing = server(() => json({ error: 'not_found' }, { status: 404 }));
    await expect(
      missing.client.subscriptions.put('abc_1', { version: 1, seenVersion: 1, pack: null }),
    ).rejects.toMatchObject({ kind: 'refused', status: 404, code: 'not_found' });
    const full = server(() =>
      json({ error: 'subscriptions_full', message: 'Full.' }, { status: 409 }),
    );
    await expect(
      full.client.subscriptions.put('abc_1', { version: 1, seenVersion: 1, pack: null }),
    ).rejects.toMatchObject({ status: 409, code: 'subscriptions_full' });
  });

  test('a bad answer is a bad answer, never a half subscription', async () => {
    const s = server(() => json({ subscriptions: [{ ...held, version: 0 }] }));
    await expect(s.client.subscriptions.list()).rejects.toMatchObject({ kind: 'bad-answer' });
  });
});
