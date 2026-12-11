import { afterEach, describe, expect, test } from 'bun:test';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import {
  WorkshopAnswerError,
  readWorkshopPage,
  readWorkshopTank,
  workshopListPath,
  workshopTankPath,
} from '../src/game/core/workshop-api';
import { ServiceUnavailable, communityTanks } from '../src/game/services/extensions';
import {
  DEFAULT_WORKSHOP_API_URL,
  WorkshopError,
  createWorkshopClient,
  workshopBaseUrl,
  workshopOrigin,
  type WorkshopFailure,
} from '../src/game/services/workshop-client';

const API = 'https://api.example';

// ---- A fake server ---------------------------------------------------------------------------

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const CODE = encodeBuildCode({
  enemy: true,
  player: false,
  parts: [part(1003), part(2001, 500)],
});

const card = (over: Record<string, unknown> = {}) => ({
  id: 'abc_DEF-123',
  name: 'Pops',
  publisher: { id: 'ann-id', handle: 'ann' },
  version: 2,
  code: CODE,
  tier: 1,
  fromLevel: null,
  usableAsEnemy: true,
  usableByPlayer: false,
  uses: { total: 10, recent: 3 },
  createdAt: 1000,
  updatedAt: 2000,
  ...over,
});
const page = (over: Record<string, unknown> = {}) => ({
  page: 1,
  pageSize: 20,
  total: 1,
  hasMore: false,
  items: [card()],
  ...over,
});
const summary = (over: Record<string, unknown> = {}) => ({
  version: 1,
  changeNote: null,
  publishedAt: 1000,
  tier: 1,
  usableAsEnemy: true,
  usableByPlayer: false,
  ...over,
});
const tankAnswer = (over: Record<string, unknown> = {}) => ({
  id: 'abc_DEF-123',
  name: 'Pops',
  publisher: { id: null, handle: null },
  latestVersion: 2,
  uses: { total: 10, recent: 3 },
  createdAt: 1000,
  updatedAt: 2000,
  version: {
    ...summary({ version: 2, changeNote: 'More guns' }),
    code: CODE,
    fromLevel: 4,
    stats: { enemy: { tier: 1 } },
    statsVersion: 1,
  },
  versions: [summary(), summary({ version: 2, changeNote: 'More guns' })],
  ...over,
});

interface Call {
  url: string;
  init: RequestInit;
}
function fakeServer(answer: (url: URL) => Response | Promise<Response> | never) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return answer(new URL(String(input)));
  }) as typeof fetch;
  return { calls, fetcher };
}
const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
const clientOn = (fetcher: typeof fetch, extra: { timeoutMs?: number; maxBytes?: number } = {}) =>
  createWorkshopClient({ baseUrl: API, fetch: fetcher, ...extra });

async function failure(promise: Promise<unknown>): Promise<WorkshopFailure> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(WorkshopError);
    return (error as WorkshopError).kind;
  }
  throw new Error('It did not fail.');
}

// ---- Addresses -------------------------------------------------------------------------------

describe('the addresses the client builds', () => {
  test('a list has one spelling: fixed order, defaults left out', () => {
    expect(workshopListPath({ tier: 3 })).toBe('/tanks?tier=3');
    expect(workshopListPath({ tier: 3, sort: 'newest', page: 1 })).toBe('/tanks?tier=3');
    expect(
      workshopListPath({
        page: 2,
        sort: 'most-used',
        publisher: 'ann-id',
        q: 'foam',
        type: 'both',
        tier: 6,
      }),
    ).toBe('/tanks?tier=6&type=both&q=foam&publisher=ann-id&sort=most-used&page=2');
  });

  test('no tier is the "All" list (decision 107): the bare address, or the other parts alone', () => {
    expect(workshopListPath({})).toBe('/tanks');
    expect(workshopListPath({ sort: 'newest', page: 1 })).toBe('/tanks');
    expect(workshopListPath({ type: 'player' })).toBe('/tanks?type=player');
  });

  test('a search is sent in its one spelling, as the server requires it', () => {
    expect(workshopListPath({ q: '  Foam   FORT ' })).toBe('/tanks?q=foam%20fort');
    // Only the letters A to Z are folded: the server's lower() folds no others.
    expect(workshopListPath({ q: 'ÉCLAIR' })).toBe('/tanks?q=%C3%89clair');
  });

  test('a search is encoded so it cannot add a part to the address', () => {
    expect(workshopListPath({ q: 'a&page=9#x' })).toBe('/tanks?q=a%26page%3D9%23x');
  });

  test('a call the API would refuse is refused before it leaves', () => {
    for (const bad of [
      { tier: 0 },
      { tier: 9 },
      { tier: 1.5 },
      { tier: Number.NaN },
      { tier: 1, type: 'all' as 'enemy' },
      { q: '' },
      { q: '   ' },
      { q: 'a'.repeat(65) },
      { publisher: '' },
      { publisher: 'a b' },
      { publisher: 'a'.repeat(65) },
      { tier: 1, sort: 'best' as 'newest' },
      { tier: 1, page: 0 },
      { tier: 1, page: 1001 },
      { tier: 1, page: 1.5 },
    ])
      expect(() => workshopListPath(bad)).toThrow(WorkshopAnswerError);
  });

  test('a tank and a version have their paths, and only a real id and number', () => {
    expect(workshopTankPath('abc_DEF-123')).toBe('/tanks/abc_DEF-123');
    expect(workshopTankPath('abc_DEF-123', 3)).toBe('/tanks/abc_DEF-123/versions/3');
    for (const id of ['', '../x', 'a/b', 'a?b', 'a'.repeat(65), 'a b'])
      expect(() => workshopTankPath(id)).toThrow(WorkshopAnswerError);
    for (const version of [0, -1, 1.5, Number.NaN, 1e12])
      expect(() => workshopTankPath('abc', version)).toThrow(WorkshopAnswerError);
  });
});

// ---- The client ------------------------------------------------------------------------------

describe('a call that works', () => {
  test('asks with a plain GET: no credentials, no header, no referrer, no redirect', async () => {
    const server = fakeServer(() => json(page()));
    await clientOn(server.fetcher).list({ tier: 1, sort: 'most-used' });
    expect(server.calls).toHaveLength(1);
    expect(server.calls[0].url).toBe(`${API}/tanks?tier=1&sort=most-used`);
    const init = server.calls[0].init;
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('omit');
    expect(init.mode).toBe('cors');
    expect(init.redirect).toBe('error');
    expect(init.referrerPolicy).toBe('no-referrer');
    expect(init.headers).toBeUndefined();
    expect(init.body).toBeUndefined();
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  test('reads a list into cards', async () => {
    const server = fakeServer(() => json(page({ total: 41, hasMore: true })));
    const result = await clientOn(server.fetcher).list({ tier: 1 });
    expect(result).toMatchObject({ page: 1, pageSize: 20, total: 41, hasMore: true });
    expect(result.items).toEqual([card()]);
  });

  test('reads a tank, and a version of it, from their own addresses', async () => {
    const server = fakeServer((url) =>
      json(
        url.pathname.endsWith('/versions/1')
          ? tankAnswer({ version: { ...tankAnswer().version, ...summary(), version: 1 } })
          : tankAnswer(),
      ),
    );
    const client = clientOn(server.fetcher);
    const latest = await client.tank('abc_DEF-123');
    const older = await client.tank('abc_DEF-123', 1);
    expect(server.calls.map((c) => c.url)).toEqual([
      `${API}/tanks/abc_DEF-123`,
      `${API}/tanks/abc_DEF-123/versions/1`,
    ]);
    expect(latest.publisher).toEqual({ id: null, handle: null });
    expect(latest.version).toMatchObject({ version: 2, code: CODE, fromLevel: 4 });
    expect(latest.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(older.id).toBe('abc_DEF-123');
  });

  test('reads a publisher from its own address, and refuses the answer of another publisher', async () => {
    const answer = { id: 'ann-id', handle: 'ann', totals: { tanks: 7, uses: 51359 } };
    const server = fakeServer(() => json(answer));
    const client = clientOn(server.fetcher);
    expect(await client.publisher('ann-id')).toEqual(answer);
    expect(server.calls[0].url).toBe(`${API}/publishers/ann-id`);
    expect(server.calls[0].init.credentials).toBe('omit');
    // A server that answers with another publisher is not believed.
    expect(await failure(client.publisher('bob-id'))).toBe('bad-answer');
  });

  test('a publisher that has no page is not-found, a bad answer is bad-answer', async () => {
    const missing = clientOn(
      fakeServer(() => json({ error: 'not_found' }, { status: 404 })).fetcher,
    );
    expect(await failure(missing.publisher('ann-id'))).toBe('not-found');
    for (const body of [
      {},
      { id: 'ann-id', handle: 'ann' },
      { id: 'ann-id', handle: 3, totals: {} },
    ])
      expect(
        await failure(clientOn(fakeServer(() => json(body)).fetcher).publisher('ann-id')),
      ).toBe('bad-answer');
    // An id that is no id is never asked.
    const server = fakeServer(() => json({}));
    expect(await failure(clientOn(server.fetcher).publisher('../tanks'))).toBe('refused');
    expect(server.calls).toHaveLength(0);
  });

  test('asks which tanks still exist with one request, and reads the ones that do', async () => {
    const server = fakeServer(() => json({ exist: ['b_2', 'a-1'] }));
    const found = await clientOn(server.fetcher).exists(['a-1', 'b_2', 'gone', 'a-1']);
    expect(server.calls.map((c) => c.url)).toEqual([`${API}/exists?tanks=a-1,b_2,gone`]);
    expect(found.exist.sort()).toEqual(['a-1', 'b_2']);
    // An older server gives no newest versions: none are read.
    expect([...found.latest]).toEqual([]);
  });

  test('the same request gives the newest version of each tank that exists', async () => {
    const server = fakeServer(() => json({ exist: ['b_2', 'a-1'], latest: { b_2: 4, 'a-1': 1 } }));
    const found = await clientOn(server.fetcher).exists(['a-1', 'b_2', 'gone']);
    expect(server.calls).toHaveLength(1);
    expect(found.exist.sort()).toEqual(['a-1', 'b_2']);
    expect([...found.latest].sort()).toEqual([
      ['a-1', 1],
      ['b_2', 4],
    ]);
  });

  test('a newest version that is not a version, or for a tank not named, refuses the whole answer', async () => {
    for (const latest of [
      { 'a-1': 0 },
      { 'a-1': 1.5 },
      { 'a-1': '2' },
      { 'a-1': 1_000_000_000 },
      { other: 2 },
      { gone: 2 },
      [2],
      'x',
      null,
    ]) {
      const server = fakeServer(() => json({ exist: ['a-1'], latest }));
      expect(await failure(clientOn(server.fetcher).exists(['a-1', 'gone']))).toBe('bad-answer');
    }
  });

  test('the same request gives the publisher of each tank that has one; an older server gives none', async () => {
    const server = fakeServer(() =>
      json({ exist: ['b_2', 'a-1'], latest: { b_2: 4 }, publisher: { 'a-1': 'pub_Ann' } }),
    );
    const found = await clientOn(server.fetcher).exists(['a-1', 'b_2']);
    expect(server.calls).toHaveLength(1);
    // The tank of a deleted account has none: it is simply not listed.
    expect([...found.publisher]).toEqual([['a-1', 'pub_Ann']]);
    const old = fakeServer(() => json({ exist: ['a-1'] }));
    expect([...(await clientOn(old.fetcher).exists(['a-1'])).publisher]).toEqual([]);
  });

  test('a publisher that is no id, or for a tank not named, refuses the whole answer', async () => {
    for (const publisher of [
      { 'a-1': 'not an id!' },
      { 'a-1': 3 },
      { 'a-1': null },
      { 'a-1': '' },
      { other: 'pub-1' },
      { gone: 'pub-1' },
      ['pub-1'],
      'x',
      null,
    ]) {
      const server = fakeServer(() => json({ exist: ['a-1'], publisher }));
      expect(await failure(clientOn(server.fetcher).exists(['a-1', 'gone']))).toBe('bad-answer');
    }
  });

  test('an answer to "which exist" that is not what was asked is refused, and nothing is guessed', async () => {
    for (const body of [{}, { exist: 'a-1' }, { exist: ['other'] }, { exist: [3] }, []]) {
      const server = fakeServer(() => json(body));
      expect(await failure(clientOn(server.fetcher).exists(['a-1']))).toBe('bad-answer');
    }
  });

  test('"which exist" is refused before it leaves for no tank, too many, or a bad id', async () => {
    const server = fakeServer(() => json({ exist: [] }));
    const client = clientOn(server.fetcher);
    expect(await failure(client.exists([]))).toBe('refused');
    expect(await failure(client.exists(['a b']))).toBe('refused');
    expect(await failure(client.exists(Array.from({ length: 101 }, (_, i) => `tank${i}`)))).toBe(
      'refused',
    );
    expect(server.calls).toEqual([]);
  });

  test('an address with a path in the setting still asks the API host', async () => {
    const server = fakeServer(() => json(page()));
    await createWorkshopClient({ baseUrl: `${API}/some/path/`, fetch: server.fetcher }).list({
      tier: 1,
    });
    expect(server.calls[0].url).toBe(`${API}/tanks?tier=1`);
  });
});

describe('a call that cannot work is always a WorkshopError', () => {
  test('with no address configured nothing is asked', async () => {
    for (const baseUrl of [null, '', '   ', 'ftp://x.example', 'not a url']) {
      const server = fakeServer(() => json(page()));
      const client = createWorkshopClient({ baseUrl, fetch: server.fetcher });
      expect(await failure(client.list({ tier: 1 })), String(baseUrl)).toBe('off');
      expect(await failure(client.tank('abc')), String(baseUrl)).toBe('off');
      expect(server.calls).toHaveLength(0);
    }
  });

  test('a bad call is refused without being asked', async () => {
    const server = fakeServer(() => json(page()));
    const client = clientOn(server.fetcher);
    expect(await failure(client.list({ tier: 0 }))).toBe('refused');
    expect(await failure(client.tank('../etc'))).toBe('refused');
    expect(await failure(client.tank('abc', 0))).toBe('refused');
    expect(server.calls).toHaveLength(0);
  });

  test('no network, a refused connection and a redirect are "unreachable"', async () => {
    const down = fakeServer(() => {
      throw new TypeError('Failed to fetch');
    });
    expect(await failure(clientOn(down.fetcher).list({ tier: 1 }))).toBe('unreachable');
    expect(await failure(clientOn(down.fetcher).tank('abc'))).toBe('unreachable');
  });

  test('a server that never answers ends the call at the time limit, even if the signal is ignored', async () => {
    const hung = fakeServer(() => new Promise<Response>(() => {}));
    const started = Date.now();
    expect(await failure(clientOn(hung.fetcher, { timeoutMs: 30 }).list({ tier: 1 }))).toBe(
      'unreachable',
    );
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test('a body that stalls after the headers ends the call at the time limit too', async () => {
    const stalled = fakeServer(
      () =>
        new Response(new ReadableStream({ start() {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    expect(await failure(clientOn(stalled.fetcher, { timeoutMs: 30 }).list({ tier: 1 }))).toBe(
      'unreachable',
    );
  });

  test('"no such tank" is told apart from a failure', async () => {
    const server = fakeServer(() => json({ error: 'not_found' }, { status: 404 }));
    expect(await failure(clientOn(server.fetcher).tank('abc'))).toBe('not-found');
  });

  test('a refusal, a busy server and a failing server each have a kind', async () => {
    for (const [status, kind] of [
      [400, 'refused'],
      [403, 'refused'],
      [429, 'server'],
      [500, 'server'],
      [503, 'server'],
    ] as const) {
      const server = fakeServer(() => json({ error: 'x' }, { status }));
      expect(await failure(clientOn(server.fetcher).list({ tier: 1 })), String(status)).toBe(kind);
    }
  });

  test('an answer that is not JSON, or not what the API says, is "bad-answer"', async () => {
    const notJson = fakeServer(() => new Response('<html>oops</html>', { status: 200 }));
    expect(await failure(clientOn(notJson.fetcher).list({ tier: 1 }))).toBe('bad-answer');
    for (const body of [
      null,
      [],
      'text',
      {},
      page({ items: 'none' }),
      page({ total: -1 }),
      page({ hasMore: 'yes' }),
      page({ items: [card({ tier: 9 })] }),
      page({ items: [card({ id: '../x' })] }),
      page({ items: [card({ code: 5 })] }),
      page({ items: [card({ publisher: null })] }),
      // A publisher has a handle and an id together, or neither (a deleted account).
      page({ items: [card({ publisher: { id: null, handle: 'ann' } })] }),
      page({ items: [card({ publisher: { id: 'ann-id', handle: null } })] }),
      page({ items: [card({ publisher: { id: '../x', handle: 'ann' } })] }),
      page({ items: [card({ uses: { total: 1 } })] }),
      page({ items: [card({ fromLevel: 'ten' })] }),
      page({ items: Array.from({ length: 101 }, () => card()) }),
    ]) {
      const server = fakeServer(() => json(body));
      expect(await failure(clientOn(server.fetcher).list({ tier: 1 })), JSON.stringify(body)).toBe(
        'bad-answer',
      );
    }
    for (const body of [
      tankAnswer({ version: null }),
      tankAnswer({ versions: [{}] }),
      tankAnswer({ latestVersion: 0 }),
      tankAnswer({ publisher: { id: 'ann-id', handle: 5 } }),
    ]) {
      const server = fakeServer(() => json(body));
      expect(await failure(clientOn(server.fetcher).tank('abc')), JSON.stringify(body)).toBe(
        'bad-answer',
      );
    }
  });

  test('an answer larger than the limit is refused, whether or not it says how large it is', async () => {
    const declared = fakeServer(
      () => new Response('{}', { status: 200, headers: { 'Content-Length': '99999' } }),
    );
    expect(await failure(clientOn(declared.fetcher, { maxBytes: 1000 }).list({ tier: 1 }))).toBe(
      'bad-answer',
    );
    const silent = fakeServer(() => json(page({ items: [card({ name: 'x'.repeat(2000) })] })));
    expect(await failure(clientOn(silent.fetcher, { maxBytes: 1000 }).list({ tier: 1 }))).toBe(
      'bad-answer',
    );
  });

  test('a streamed answer with no length is cut off at the limit, in bytes not characters', async () => {
    let cancelled = false;
    const endless = fakeServer(
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.enqueue(new TextEncoder().encode('x'.repeat(400)));
            },
            cancel() {
              cancelled = true;
            },
          }),
          { status: 200 },
        ),
    );
    expect(await failure(clientOn(endless.fetcher, { maxBytes: 1000 }).list({ tier: 1 }))).toBe(
      'bad-answer',
    );
    expect(cancelled).toBe(true);
    // 400 characters of three bytes each are 1200 bytes.
    const wide = fakeServer(
      () =>
        new Response(JSON.stringify(page({ items: [card({ name: '€'.repeat(400) })] })), {
          status: 200,
        }),
    );
    expect(await failure(clientOn(wide.fetcher, { maxBytes: 1500 }).list({ tier: 1 }))).toBe(
      'bad-answer',
    );
  });

  test('a fetch that returns something that is no response is still a WorkshopError', async () => {
    const odd = { fetcher: (async () => ({ status: 200, ok: true })) as unknown as typeof fetch };
    expect(await failure(clientOn(odd.fetcher).list({ tier: 1 }))).toBe('unreachable');
  });

  test('a tank answer for another tank or another version is refused', async () => {
    const answers = [
      tankAnswer({ id: 'other' }),
      tankAnswer({ latestVersion: 3 }),
      tankAnswer({ versions: [summary()] }),
    ];
    for (const body of answers) {
      const server = fakeServer(() => json(body));
      expect(
        await failure(clientOn(server.fetcher).tank('abc_DEF-123')),
        JSON.stringify(body),
      ).toBe('bad-answer');
    }
    // Version 1 asked for, version 2 shown.
    const wrong = fakeServer(() => json(tankAnswer()));
    expect(await failure(clientOn(wrong.fetcher).tank('abc_DEF-123', 1))).toBe('bad-answer');
  });

  test('one long handle does not make the page unusable', () => {
    const long = card({ publisher: { id: 'h-id', handle: 'h'.repeat(200) } });
    expect(readWorkshopPage(page({ items: [long] })).items[0].publisher.handle).toHaveLength(200);
  });

  test('the readers refuse what the client would', () => {
    expect(() => readWorkshopPage({})).toThrow(WorkshopAnswerError);
    expect(() => readWorkshopTank({})).toThrow(WorkshopAnswerError);
    expect(readWorkshopPage(page()).items).toHaveLength(1);
  });
});

// ---- The configuration -----------------------------------------------------------------------

describe('where the API is', () => {
  const saved = process.env.NEXT_PUBLIC_WORKSHOP_API_URL;
  afterEach(() => {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_WORKSHOP_API_URL;
    else process.env.NEXT_PUBLIC_WORKSHOP_API_URL = saved;
  });

  test('is the decided host unless the build says otherwise, and empty turns the workshop off', () => {
    expect(DEFAULT_WORKSHOP_API_URL).toBe('https://api-soaptank.wijma.cloud');
    delete process.env.NEXT_PUBLIC_WORKSHOP_API_URL;
    expect(workshopBaseUrl()).toBe('https://api-soaptank.wijma.cloud');
    process.env.NEXT_PUBLIC_WORKSHOP_API_URL = 'http://localhost:8080/';
    expect(workshopBaseUrl()).toBe('http://localhost:8080');
    process.env.NEXT_PUBLIC_WORKSHOP_API_URL = '';
    expect(workshopBaseUrl()).toBeNull();
  });

  test('only an http or https address is an address', () => {
    expect(workshopOrigin('https://a.example/x?y#z')).toBe('https://a.example');
    expect(workshopOrigin('javascript:alert(1)')).toBeNull();
    expect(workshopOrigin('data:text/plain,hi')).toBeNull();
    expect(workshopOrigin(undefined)).toBeNull();
  });
});

// ---- The game's hook -------------------------------------------------------------------------

describe('community, the game’s hook', () => {
  const hook = (fetcher: typeof fetch, baseUrl: string | null = API) =>
    communityTanks(() => createWorkshopClient({ baseUrl, fetch: fetcher }));

  test('a search without a tier asks nothing and is "not connected"', async () => {
    const server = fakeServer(() => json(page()));
    await expect(hook(server.fetcher).search({ avatar: false })).rejects.toThrow(
      'Community tank search is not connected.',
    );
    expect(server.calls).toHaveLength(0);
  });

  test('every failure of the workshop is "not connected"', async () => {
    const down = fakeServer(() => {
      throw new TypeError('Failed to fetch');
    });
    const error = await hook(down.fetcher)
      .search({ avatar: false, classId: 1 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceUnavailable);
    expect((error as Error).message).toBe('Community tank search is not connected.');
    await expect(
      hook(down.fetcher, null).search({ avatar: false, classId: 1 }),
    ).rejects.toBeInstanceOf(ServiceUnavailable);
  });

  test('a search asks for the tier and the role, and gives designs named and credited as published', async () => {
    const server = fakeServer(() =>
      json(
        page({
          items: [card(), card({ id: 'two', name: 'Gone', publisher: { id: null, handle: null } })],
        }),
      ),
    );
    const designs = await hook(server.fetcher).search({ avatar: false, classId: 1 });
    expect(server.calls[0].url).toBe(`${API}/tanks?tier=1&type=enemy`);
    expect(designs.map((d) => [d.name, d.author])).toEqual([
      ['Pops', 'ann'],
      ['Gone', 'deleted user'],
    ]);
    const players = fakeServer(() => json(page({ items: [] })));
    await hook(players.fetcher).search({ avatar: true, classId: 2 });
    expect(players.calls[0].url).toBe(`${API}/tanks?tier=2&type=player`);
  });

  test('a tank the game cannot read is left out, not an error for the others', async () => {
    const server = fakeServer(() =>
      json(page({ items: [card({ code: 'ST2.nonsense' }), card({ id: 'ok', name: 'Fine' })] })),
    );
    const designs = await hook(server.fetcher).search({ avatar: false, classId: 1 });
    expect(designs.map((d) => d.name)).toEqual(['Fine']);
  });

  test('publishing is not connected yet and asks nothing', async () => {
    const server = fakeServer(() => json({}));
    await expect(hook(server.fetcher).publish({} as never)).rejects.toThrow(
      'Community tank sharing is not connected.',
    );
    expect(server.calls).toHaveLength(0);
  });
});
