import { describe, expect, test } from 'bun:test';
import { CLOUDFLARE_API, PURGE_BATCH_SIZE, cloudflarePurge } from '../src/cloudflare-purge';
import { purgeQuietly } from '../src/purge';

/** A fake of `fetch`: nothing here reaches Cloudflare. */
function fake(answer: () => Response = () => Response.json({ success: true, errors: [] })) {
  const calls: { url: string; init: RequestInit; body: { files: string[] } }[] = [];
  const send = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    return answer();
  }) as unknown as typeof fetch;
  return { calls, send };
}

const ORIGIN = 'https://api-soaptank.wijma.cloud';
const ZONE = 'z'.repeat(32);
const TOKEN = 'secret-purge-token';
const build = (send: typeof fetch) =>
  cloudflarePurge({ zoneId: ZONE, token: TOKEN, origin: ORIGIN, fetch: send });

describe('the Cloudflare purge', () => {
  test('posts full addresses to the zone, with the token as a bearer', async () => {
    const { calls, send } = fake();
    await build(send).purge(['/tanks/t1', '/tanks/t1/versions/1']);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${CLOUDFLARE_API}/zones/${ZONE}/purge_cache`);
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toEqual({
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    });
    expect(calls[0]!.body).toEqual({
      files: [`${ORIGIN}/tanks/t1`, `${ORIGIN}/tanks/t1/versions/1`],
    });
  });

  test('purges by address only: never the whole zone', async () => {
    const { calls, send } = fake();
    await build(send).purge(['/packs']);
    expect(Object.keys(calls[0]!.body)).toEqual(['files']);
  });

  test('sends a repeated path once', async () => {
    const { calls, send } = fake();
    await build(send).purge(['/publishers/a', '/publishers/a', '/packs']);
    expect(calls[0]!.body.files).toEqual([`${ORIGIN}/publishers/a`, `${ORIGIN}/packs`]);
  });

  test(`splits a long list into calls of at most ${PURGE_BATCH_SIZE}`, async () => {
    const { calls, send } = fake();
    const paths = Array.from({ length: PURGE_BATCH_SIZE * 2 + 5 }, (_, i) => `/tanks/t${i}`);
    await build(send).purge(paths);
    expect(calls.map((c) => c.body.files.length)).toEqual([PURGE_BATCH_SIZE, PURGE_BATCH_SIZE, 5]);
    expect(calls.flatMap((c) => c.body.files)).toEqual(paths.map((p) => `${ORIGIN}${p}`));
  });

  test('nothing to purge makes no call', async () => {
    const { calls, send } = fake();
    await build(send).purge([]);
    expect(calls).toEqual([]);
  });

  test('a refusal throws with the status and the error code, and never the token', async () => {
    const { send } = fake(() =>
      Response.json(
        { success: false, errors: [{ code: 10000, message: 'Authentication error' }] },
        { status: 403 },
      ),
    );
    const error = await build(send)
      .purge(['/tanks/t1'])
      .catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Cloudflare refused the purge (403, error 10000)');
    expect((error as Error).message).not.toContain(TOKEN);
  });

  test('a 200 that says success: false, or is not JSON, is a failure too', async () => {
    for (const answer of [
      () => Response.json({ success: false, errors: [] }),
      () => new Response('<html>', { status: 200 }),
    ]) {
      const { send } = fake(answer);
      await expect(build(send).purge(['/packs'])).rejects.toThrow(/Cloudflare refused the purge/);
    }
  });

  test('a failed batch does not stop the rest: every other batch is still sent, the failure is thrown at the end', async () => {
    let n = 0;
    const { calls, send } = fake(() =>
      ++n === 1
        ? Response.json({ success: false }, { status: 429 })
        : Response.json({ success: true }),
    );
    const paths = Array.from({ length: PURGE_BATCH_SIZE * 2 + 1 }, (_, i) => `/tanks/t${i}`);
    await expect(build(send).purge(paths)).rejects.toThrow('Cloudflare refused the purge (429)');
    expect(calls).toHaveLength(3);
  });

  test('several failed batches are one error with the count', async () => {
    const { calls, send } = fake(() => Response.json({ success: false }, { status: 500 }));
    const paths = Array.from({ length: PURGE_BATCH_SIZE * 3 }, (_, i) => `/tanks/t${i}`);
    await expect(build(send).purge(paths)).rejects.toThrow(
      'Cloudflare refused the purge (500) (3 of 3 calls failed)',
    );
    expect(calls).toHaveLength(3);
  });

  test('a failed purge is reported, never thrown, through purgeQuietly', async () => {
    const { send } = fake(() => Response.json({ success: false }, { status: 500 }));
    expect(await purgeQuietly(build(send), ['/packs'])).toBe(false);
  });

  test('a network failure is reported, never thrown, through purgeQuietly', async () => {
    const down = (async () => {
      throw new Error('connection refused');
    }) as unknown as typeof fetch;
    expect(await purgeQuietly(build(down), ['/packs'])).toBe(false);
  });
});
