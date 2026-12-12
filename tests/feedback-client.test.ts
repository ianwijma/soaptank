import { afterEach, expect, test } from 'bun:test';
import { browserFeedbackClient, withTimeout } from '../src/game/services/feedback-client';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A fetch that never answers, but stops when its request is aborted. */
function stalledFetch(seen: { aborted: boolean }) {
  return ((_input: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        seen.aborted = true;
        reject(new DOMException('aborted', 'AbortError'));
      });
    })) as typeof fetch;
}

test('withTimeout gives the answer, or the fallback when the work fails or is too slow', async () => {
  expect(await withTimeout(Promise.resolve('key'), null, 50)).toBe('key');
  expect(await withTimeout(Promise.reject(new Error('x')), null, 50)).toBeNull();
  expect(await withTimeout(new Promise<string>(() => {}), null, 20)).toBeNull();
});

test('a stalled site key request ends in no key (Unavailable) and is aborted', async () => {
  const seen = { aborted: false };
  globalThis.fetch = stalledFetch(seen);
  const started = Date.now();
  expect(await browserFeedbackClient({ configTimeoutMs: 30 }).siteKey()).toBeNull();
  expect(Date.now() - started).toBeLessThan(1000);
  expect(seen.aborted).toBe(true);
});

test('the site key is read from the game server; a failed or empty answer is no key', async () => {
  const answer = (status: number, body: unknown) =>
    (async () => Response.json(body, { status })) as unknown as typeof fetch;
  globalThis.fetch = answer(200, { turnstileSiteKey: ' 0xkey ' });
  expect(await browserFeedbackClient().siteKey()).toBe('0xkey');
  globalThis.fetch = answer(200, { turnstileSiteKey: null });
  expect(await browserFeedbackClient().siteKey()).toBeNull();
  globalThis.fetch = answer(500, { turnstileSiteKey: '0xkey' });
  expect(await browserFeedbackClient().siteKey()).toBeNull();
  globalThis.fetch = (async () => {
    throw new TypeError('offline');
  }) as unknown as typeof fetch;
  expect(await browserFeedbackClient().siteKey()).toBeNull();
});
