import { afterEach, describe, expect, test } from 'bun:test';
import sharp from 'sharp';
import { createApp } from '../src/app';
import { readConfig, type FeedbackConfig } from '../src/config';
import {
  MAX_REF_ATTEMPTS,
  MAX_PERFORMANCE_BYTES,
  MAX_PERFORMANCE_UNZIPPED_BYTES,
  MAX_SAVE_BYTES,
  MAX_SAVE_UNZIPPED_BYTES,
  MAX_SCREENSHOT_BYTES,
} from '../src/feedback-attachments';
import { setMonitoringForTests } from '../src/monitoring';
import {
  MAX_FEEDBACK_DETAILS_BYTES,
  MAX_FEEDBACK_DETAILS_DEPTH,
  MAX_FEEDBACK_PARTS,
  MAX_FEEDBACK_REQUEST_BYTES,
} from '../src/limits';
import {
  FEEDBACK_PER_ADDRESS_PER_HOUR,
  FEEDBACK_PER_DAY,
  FEEDBACK_SHARED_KEY,
  GITHUB_BODY_LIMIT,
  PREVIEW_FEEDBACK_PER_ADDRESS_PER_HOUR,
  PREVIEW_FEEDBACK_PER_DAY,
  SERVER_VERSION,
  feedbackIssue,
  hashAddress,
  sanitiseMessage,
} from '../src/routes/feedback';
import { feedbackHits } from '../src/schema';
import { NOW, TEST_AUTH, throwawayDatabase } from './helpers';

const AUTH = { ...TEST_AUTH, behindCloudflare: true };
const GAME = AUTH.gameOrigin;
const SECRETS: FeedbackConfig = {
  // A made-up repository: the code names none, the deployment does (decision 119).
  repository: 'example-owner/example-feedback',
  githubToken: 'ghp_fake_token_for_tests',
  turnstileSecret: 'fake-turnstile-secret',
  hashSecret: 'fake-hash-secret',
};
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

interface Call {
  url: string;
  init: RequestInit;
}

/** A fake Turnstile and GitHub: records every call, answers as told. */
function world(
  options: {
    feedback?: FeedbackConfig | null;
    /** False: no login is configured, as in a preview. */
    login?: boolean;
    /** `SOAPTANK_BEHIND_CLOUDFLARE` read without a login (decision 197). */
    behind?: boolean;
    turnstile?: boolean;
    /** The host name Turnstile reports. Left out: the host of the request's `Origin`. */
    hostname?: string | null;
    /**
     * `refuse`: a complete 401. `error` and `gateway`: a complete 500, or a gateway's 502 (GitHub
     * may have made the issue). `throw`: the connection drops. `timeout`: the request times out.
     * `truncated`: a 201 whose body breaks off.
     */
    github?: 'ok' | 'refuse' | 'error' | 'gateway' | 'throw' | 'timeout' | 'truncated';
    /** The backend's own version. Left out: `1.2.3`, the version the default report sends. */
    version?: string;
    /**
     * The Git Data API. `missing`: no `attachments` branch yet. `conflicts`: how many times the
     * branch moved before the ref update. `refuse`: blobs are refused (403). `throw`: the
     * connection drops on the first blob.
     */
    git?: { missing?: boolean; conflicts?: number; refuse?: boolean; throw?: boolean };
    /** The edit of the issue after the upload: `refuse` is a 403, `throw` drops the connection. */
    edit?: 'ok' | 'refuse' | 'throw';
  } = {},
) {
  const connection = throwawayDatabase();
  cleanups.push(() => connection.close());
  let now = NOW;
  let lastOrigin = GAME;
  const calls: Call[] = [];
  const feedbackFetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('challenges.cloudflare.com')) {
      const hostname =
        options.hostname === undefined ? new URL(lastOrigin).hostname : options.hostname;
      return Response.json({
        success: options.turnstile ?? true,
        ...(hostname === null ? {} : { hostname }),
      });
    }
    if (url.includes('/git/')) {
      const git = options.git ?? {};
      const sha = (n: number) => n.toString(16).padStart(40, '0');
      const method = init.method ?? 'GET';
      if (url.endsWith('/git/blobs')) {
        if (git.throw) throw new Error('network down');
        if (git.refuse) return Response.json({ message: 'Forbidden' }, { status: 403 });
        return Response.json({ sha: sha(calls.length) }, { status: 201 });
      }
      if (url.includes('/git/ref/heads/attachments'))
        return git.missing
          ? Response.json({ message: 'Not Found' }, { status: 404 })
          : Response.json({ object: { sha: sha(0xc0) } });
      if (url.includes('/git/commits/')) return Response.json({ tree: { sha: sha(0x70) } });
      if (url.endsWith('/git/trees') || url.endsWith('/git/commits'))
        return Response.json({ sha: sha(calls.length) }, { status: 201 });
      if (method === 'PATCH' || url.endsWith('/git/refs')) {
        if ((git.conflicts ?? 0) > 0) {
          git.conflicts!--;
          return Response.json({ message: 'Update is not a fast forward' }, { status: 422 });
        }
        return Response.json(
          { object: { sha: sha(1) } },
          { status: method === 'PATCH' ? 200 : 201 },
        );
      }
      return Response.json({ message: 'Not Found' }, { status: 404 });
    }
    if (/\/issues\/\d+$/.test(url) && init.method === 'PATCH') {
      if (options.edit === 'throw') throw new Error('network down');
      if (options.edit === 'refuse')
        return Response.json({ message: 'Forbidden' }, { status: 403 });
      return Response.json({ number: Number(url.split('/').pop()) });
    }
    if (options.github === 'throw') throw new Error('network down');
    if (options.github === 'timeout')
      throw new DOMException('The operation timed out.', 'TimeoutError');
    if (options.github === 'refuse')
      return Response.json({ message: 'Bad credentials' }, { status: 401 });
    if (options.github === 'error') return new Response('Server Error', { status: 500 });
    if (options.github === 'gateway') return new Response('Bad Gateway', { status: 502 });
    if (options.github === 'truncated') return new Response('{"number": 4', { status: 201 });
    return Response.json({ number: 42 }, { status: 201 });
  };
  const app = createApp(connection, {
    now: () => now,
    auth: options.login === false ? null : AUTH,
    ...(options.behind === undefined ? {} : { behindCloudflare: options.behind }),
    feedback: options.feedback === undefined ? SECRETS : options.feedback,
    feedbackFetch,
    feedbackVersion: options.version ?? '1.2.3',
  });
  const send = (
    fields: Record<string, string> = {},
    headers: Record<string, string> = {},
    ip = '203.0.113.7',
    files: [string, Blob][] = [],
  ) => {
    const form = new FormData();
    const all: Record<string, string> = {
      message: 'The pause button is hidden.',
      details: JSON.stringify({ build: { version: '1.2.3' } }),
      turnstileToken: 'token-ok',
      ...fields,
    };
    for (const [name, value] of Object.entries(all)) form.set(name, value);
    for (const [name, blob] of files) form.append(name, blob, `${name}.bin`);
    lastOrigin = headers.Origin || GAME;
    return app.request('/api/feedback', {
      method: 'POST',
      body: form,
      headers: { Origin: GAME, 'CF-Connecting-IP': ip, ...headers },
    });
  };
  return {
    app,
    connection,
    calls,
    send,
    advance: (ms: number) => (now += ms),
    github: () => calls.filter((call) => call.url.includes('api.github.com')),
    turnstile: () => calls.filter((call) => call.url.includes('challenges.cloudflare.com')),
    /** The issue that was created, as GitHub was asked for it. */
    issue: () => JSON.parse(String(calls.find((c) => c.url.endsWith('/issues'))!.init.body)),
    /** The edit of the issue after the upload: its URL and body, or null when there was none. */
    edit: () => {
      const call = calls.find((c) => /\/issues\/\d+$/.test(c.url) && c.init.method === 'PATCH');
      return call ? { url: call.url, ...JSON.parse(String(call.init.body)) } : null;
    },
    /** The calls to the Git Data API, as `METHOD path`. */
    git: () =>
      calls
        .filter((call) => call.url.includes('/git/'))
        .map((call) => `${call.init.method ?? 'GET'} ${call.url.split('/git/')[1]}`),
    /** Every GitHub call in order, as `METHOD path` after the repository. */
    order: () =>
      calls
        .filter((call) => call.url.includes('api.github.com'))
        .map(
          (call) =>
            `${call.init.method ?? 'GET'} ${call.url.split(`/repos/${SECRETS.repository}/`)[1]}`,
        ),
    /** Sends a report with these files, e.g. `[['screenshot', webp()]]`. */
    sendFiles: (files: [string, Blob][], fields: Record<string, string> = {}) =>
      send(fields, {}, '203.0.113.7', files),
  };
}

describe('POST /api/feedback is off without its secrets (decision 87)', () => {
  test('without secrets the route answers 503 and nothing is called', async () => {
    const w = world({ feedback: null });
    const response = await w.send();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'feedback_unavailable' });
    expect(w.calls).toEqual([]);
  });

  test('the configuration holds the feedback settings only when all four are set, and a missing one never fails', () => {
    const all = {
      SOAPTANK_FEEDBACK_GITHUB_TOKEN: 'a',
      SOAPTANK_TURNSTILE_SECRET: 'b',
      SOAPTANK_FEEDBACK_HASH_SECRET: 'c',
      SOAPTANK_FEEDBACK_REPOSITORY: 'example-owner/example-feedback',
    };
    expect(readConfig({ NODE_ENV: 'development', ...all }).feedback).toEqual({
      githubToken: 'a',
      turnstileSecret: 'b',
      hashSecret: 'c',
      repository: 'example-owner/example-feedback',
    });
    for (const missing of Object.keys(all)) {
      const env: Record<string, string> = { NODE_ENV: 'development', ...all };
      delete env[missing];
      expect(readConfig(env).feedback).toBeUndefined();
    }
    expect(readConfig({ NODE_ENV: 'development' }).feedback).toBeUndefined();
  });

  test('the repository must be owner/name; a wrong value stops the start and names the variable (decision 119)', () => {
    const env = (value: string) => ({
      NODE_ENV: 'development',
      SOAPTANK_FEEDBACK_REPOSITORY: value,
    });
    for (const good of ['a/b', 'Example-Owner/example.feedback_2', 'x'.repeat(39) + '/y'])
      expect(() => readConfig(env(good))).not.toThrow();
    for (const bad of [
      'example-feedback',
      '/example-feedback',
      'owner/',
      'owner/name/extra',
      'owner name/repo',
      '-owner/repo',
      'owner/..',
      'owner/re po',
      'https://github.com/owner/repo',
      'owner/repo.git/',
      'x'.repeat(40) + '/y',
    ])
      expect(() => readConfig(env(bad))).toThrow(
        /SOAPTANK_FEEDBACK_REPOSITORY must be a GitHub repository as owner\/name/,
      );
    // Unset or empty is the same as missing: feedback is off, the start goes on.
    expect(readConfig(env('  ')).feedback).toBeUndefined();
  });
});

describe('the origin', () => {
  test('another origin, or none, is refused with no CORS headers and nothing is called', async () => {
    const w = world();
    for (const origin of [
      'https://evil.example',
      // Not owned (docs/v2-plan.md), so not allowed.
      'https://soaptank.net',
      'http://soaptank.wijma.cloud',
      'https://soaptank-pr-x.wijma.cloud',
      'https://soaptank-pr-9.wijma.cloud.evil.example',
      'https://soaptank-pr-9.wijma.cloud:8443',
      undefined,
    ]) {
      const response = await w.send({}, origin === undefined ? { Origin: '' } : { Origin: origin });
      expect(response.status).toBe(403);
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    expect(w.calls).toEqual([]);
  });

  test('the game origin gets CORS for itself alone and is never cached', async () => {
    const w = world();
    const response = await w.send();
    expect(response.status).toBe(201);
    expect(response.headers.get('access-control-allow-origin')).toBe(GAME);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('vary')).toBe('Origin');
  });

  test('a preview origin is accepted and echoed alone, with or without a login', async () => {
    for (const login of [true, false]) {
      const w = world({ login });
      const response = await w.send({}, { Origin: 'https://soaptank-pr-12.wijma.cloud' });
      expect(response.status).toBe(201);
      expect(response.headers.get('access-control-allow-origin')).toBe(
        'https://soaptank-pr-12.wijma.cloud',
      );
    }
  });

  test('without a login the game origin works, the address header is not trusted and all share one counter (decision 112)', async () => {
    const w = world({ login: false });
    // Changed from the earlier "2 then 429": the limit is now 10 an hour (decision 111).
    for (let i = 0; i < FEEDBACK_PER_ADDRESS_PER_HOUR; i++)
      expect((await w.send({}, {}, `192.0.2.${i + 1}`)).status).toBe(201);
    // Another header value does not make another player: with no trustworthy address the hourly
    // counter is one shared key.
    expect((await w.send()).status).toBe(429);
    expect((await w.send({}, {}, '198.51.100.9')).status).toBe(429);
    const rows = w.connection.db.select().from(feedbackHits).all();
    expect(rows).toHaveLength(FEEDBACK_PER_ADDRESS_PER_HOUR);
    expect(rows.map((row) => row.addressHash)).toEqual(
      rows.map(() => hashAddress(SECRETS.hashSecret, FEEDBACK_SHARED_KEY)),
    );
    // The header is not sent on to Turnstile as the person's address either.
    for (const call of w.turnstile())
      expect((call.init.body as URLSearchParams).get('remoteip')).toBeNull();
  });

  test('with a login, the tunnel setting decides whether the address header is trusted', async () => {
    const world2 = (behindCloudflare: boolean) => {
      const connection = throwawayDatabase();
      cleanups.push(() => connection.close());
      return {
        connection,
        app: createApp(connection, {
          now: () => NOW,
          auth: { ...TEST_AUTH, behindCloudflare },
          feedback: SECRETS,
          feedbackFetch: async (input) =>
            String(input).includes('cloudflare')
              ? Response.json({ success: true, hostname: new URL(GAME).hostname })
              : Response.json({ number: 5 }, { status: 201 }),
        }),
      };
    };
    const post = (app: ReturnType<typeof world2>['app'], ip: string) => {
      const form = new FormData();
      form.set('message', 'hello');
      form.set('details', '{}');
      form.set('turnstileToken', 't');
      return app.request('/api/feedback', {
        method: 'POST',
        body: form,
        headers: { Origin: GAME, 'CF-Connecting-IP': ip },
      });
    };
    // Changed numbers only: 10 an hour per address instead of 2 (decision 111).
    const behind = world2(true);
    for (let i = 0; i < FEEDBACK_PER_ADDRESS_PER_HOUR; i++)
      expect((await post(behind.app, '192.0.2.1')).status).toBe(201);
    expect((await post(behind.app, '192.0.2.1')).status).toBe(429);
    expect((await post(behind.app, '192.0.2.2')).status).toBe(201);
    // Not behind the tunnel: the header values are one shared counter (decision 112).
    const direct = world2(false);
    for (let i = 0; i < FEEDBACK_PER_ADDRESS_PER_HOUR; i++)
      expect((await post(direct.app, `192.0.2.${i + 1}`)).status).toBe(201);
    expect((await post(direct.app, '192.0.2.200')).status).toBe(429);
  });

  test('without a login and without the secrets the answer is 503', async () => {
    const w = world({ login: false, feedback: null });
    expect((await w.send()).status).toBe(503);
  });

  test('allowed origins can be injected through the route options', async () => {
    const { feedbackRoutes } = await import('../src/routes/feedback');
    const { Hono } = await import('hono');
    const connection = throwawayDatabase();
    cleanups.push(() => connection.close());
    const app = new Hono().route(
      '/',
      feedbackRoutes(connection, {
        feedback: SECRETS,
        allowedOrigins: ['http://localhost:3000'],
        feedbackFetch: async (input) =>
          String(input).includes('cloudflare')
            ? Response.json({ success: true, hostname: 'localhost' })
            : Response.json({ number: 3 }, { status: 201 }),
      }),
    );
    const send = (origin: string) => {
      const form = new FormData();
      form.set('message', 'hello');
      form.set('details', '{}');
      form.set('turnstileToken', 't');
      return app.request('/api/feedback', {
        method: 'POST',
        body: form,
        headers: { Origin: origin },
      });
    };
    expect((await send('http://localhost:3000')).status).toBe(201);
    expect((await send(GAME)).status).toBe(403);
  });

  test('the preflight is answered for the game origin and refused for others', async () => {
    const w = world();
    const own = await w.app.request('/api/feedback', {
      method: 'OPTIONS',
      headers: { Origin: GAME },
    });
    expect(own.status).toBe(204);
    expect(own.headers.get('access-control-allow-origin')).toBe(GAME);
    const other = await w.app.request('/api/feedback', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    });
    expect(other.status).toBe(403);
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('the origin is checked before the secrets: another origin is 403 even when feedback is off', async () => {
    const w = world({ feedback: null });
    expect((await w.send({}, { Origin: 'https://evil.example' })).status).toBe(403);
  });
});

describe('the body', () => {
  test('an empty or blank message is 400', async () => {
    const w = world();
    expect((await w.send({ message: '' })).status).toBe(400);
    expect((await w.send({ message: '   \n ' })).status).toBe(400);
    expect(w.calls).toEqual([]);
  });

  test('2,000 characters pass and 2,001 are 400', async () => {
    const w = world();
    expect((await w.send({ message: 'x'.repeat(2001) })).status).toBe(400);
    expect(w.calls).toEqual([]);
    expect((await w.send({ message: 'x'.repeat(2000) })).status).toBe(201);
  });

  test('details that are not a JSON object are 400', async () => {
    const w = world();
    for (const details of ['not json', '[1]', 'null', '"text"', '12']) {
      const response = await w.send({ details });
      expect(response.status).toBe(400);
    }
    expect(w.calls).toEqual([]);
  });

  test('a body that is not multipart is 400', async () => {
    const w = world();
    const response = await w.app.request('/api/feedback', {
      method: 'POST',
      body: JSON.stringify({ message: 'hello' }),
      headers: { Origin: GAME, 'Content-Type': 'application/json' },
    });
    expect(response.status).toBe(400);
  });

  test('details that are too big, too deep or too wide are refused and count no hit', async () => {
    const w = world();
    const deep = (levels: number) => {
      let value: unknown = 'x';
      for (let i = 0; i < levels; i++) value = { a: value };
      return value;
    };
    const wide = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`k${i}`, 1]));
    const tooBig = { text: 'x'.repeat(MAX_FEEDBACK_DETAILS_BYTES) };
    // Few bytes in the text, but each "é" is two bytes in UTF-8.
    const wideBytes = { text: 'é'.repeat(MAX_FEEDBACK_DETAILS_BYTES / 2) };
    for (const details of [
      tooBig,
      wideBytes,
      deep(MAX_FEEDBACK_DETAILS_DEPTH + 1),
      deep(5000),
      wide,
      { list: Array.from({ length: 1001 }, () => 0) },
    ]) {
      const response = await w.send({ details: JSON.stringify(details) });
      expect(response.status).toBe(413);
      expect(await response.json()).toEqual({ error: 'details_too_large' });
    }
    // Not even Turnstile was asked, and nothing was counted.
    expect(w.calls).toEqual([]);
    expect(w.connection.db.select().from(feedbackHits).all()).toEqual([]);
    // Within the bounds still passes.
    expect(
      (await w.send({ details: JSON.stringify(deep(MAX_FEEDBACK_DETAILS_DEPTH - 1)) })).status,
    ).toBe(201);
  });

  test("the worst report the bounds allow renders to an issue under GitHub's limit", async () => {
    const GITHUB_BODY_LIMIT = 65_536;
    // Backticks grow by a third when the fence is kept shut, a lone "<" grows fourfold in the
    // message, and a deep, wide object grows by its indentation in the pretty print.
    const nest = (levels: number, leaf: unknown): unknown =>
      levels === 0 ? leaf : { k: nest(levels - 1, leaf) };
    const worst: Record<string, unknown>[] = [
      { text: '`'.repeat(MAX_FEEDBACK_DETAILS_BYTES - 12) },
      Object.fromEntries(Array.from({ length: 999 }, (_, i) => [`${'k'.repeat(18)}${i}`, 0])),
      nest(MAX_FEEDBACK_DETAILS_DEPTH - 1, 'x'.repeat(30_000)) as Record<string, unknown>,
      { list: Array.from({ length: 998 }, () => 0) },
    ];
    for (const details of worst) {
      expect(new TextEncoder().encode(JSON.stringify(details)).length).toBeLessThanOrEqual(
        MAX_FEEDBACK_DETAILS_BYTES,
      );
      const issue = feedbackIssue('<'.repeat(2000), details, GAME);
      expect(issue.body.length).toBeLessThan(GITHUB_BODY_LIMIT);
      const w = world();
      expect(
        (await w.send({ message: '<'.repeat(2000), details: JSON.stringify(details) })).status,
      ).toBe(201);
    }
  });

  test("a report within the bounds whose rendered issue passes GitHub's limit is 413 and counts nothing", async () => {
    // Each backtick run grows by a third and each line takes 16 spaces of indentation, and every
    // "<" of the message becomes "&lt;": the details stay within every bound, the body does not.
    const nest = (levels: number, leaf: unknown): unknown =>
      levels === 0 ? leaf : { k: nest(levels - 1, leaf) };
    const details = nest(
      MAX_FEEDBACK_DETAILS_DEPTH - 1,
      Array.from({ length: 990 }, () => '`'.repeat(30)),
    ) as Record<string, unknown>;
    const raw = JSON.stringify(details);
    expect(new TextEncoder().encode(raw).length).toBeLessThanOrEqual(MAX_FEEDBACK_DETAILS_BYTES);
    expect(feedbackIssue('<'.repeat(2000), details, GAME).body.length).toBeGreaterThan(
      GITHUB_BODY_LIMIT,
    );
    const w = world();
    const response = await w.send({ message: '<'.repeat(2000), details: raw });
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: 'details_too_large' });
    expect(w.calls).toEqual([]);
    expect(w.connection.db.select().from(feedbackHits).all()).toEqual([]);
    // The same details with a short message fit, and pass.
    expect((await w.send({ message: 'short', details: raw })).status).toBe(201);
  });

  test('a refused report does not use up the rate limit', async () => {
    const w = world();
    for (let i = 0; i < 5; i++)
      expect((await w.send({ details: JSON.stringify({ t: 'x'.repeat(40_000) }) })).status).toBe(
        413,
      );
    expect((await w.send()).status).toBe(201);
    expect((await w.send()).status).toBe(201);
  });

  test('a body over the limit is 413', async () => {
    const w = world();
    const response = await w.send({ message: 'x'.repeat(2 * 1024 * 1024) });
    expect(response.status).toBe(413);
    expect(w.calls).toEqual([]);
  });
});

describe('Turnstile', () => {
  test('a failed check is 403, calls no issue and stores no hit', async () => {
    const w = world({ turnstile: false });
    const response = await w.send();
    expect(response.status).toBe(403);
    expect(w.turnstile()).toHaveLength(1);
    expect(w.github()).toHaveLength(0);
    expect(w.connection.db.select().from(feedbackHits).all()).toEqual([]);
  });

  test('a missing token is 403 without asking Turnstile', async () => {
    const w = world();
    expect((await w.send({ turnstileToken: '' })).status).toBe(403);
    expect(w.calls).toEqual([]);
  });

  test('it is asked with the secret, the token and the address', async () => {
    const w = world();
    await w.send();
    const body = w.turnstile()[0]!.init.body as URLSearchParams;
    expect(body.get('secret')).toBe(SECRETS.turnstileSecret);
    expect(body.get('response')).toBe('token-ok');
    expect(body.get('remoteip')).toBe('203.0.113.7');
  });

  test('a token for another host name is 403, calls no issue and stores no hit', async () => {
    for (const hostname of [
      'evil.example',
      'soaptank-pr-9.wijma.cloud', // a preview's token, replayed at the game
      'soaptank.wijma.cloud.evil.example',
      '',
      null, // no host name in the answer
    ]) {
      const w = world({ hostname });
      const response = await w.send();
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'turnstile_failed' });
      expect(w.turnstile()).toHaveLength(1);
      expect(w.github()).toHaveLength(0);
      expect(w.connection.db.select().from(feedbackHits).all()).toEqual([]);
    }
  });

  test('a token for the preview that sends it passes, for another preview it does not', async () => {
    const previewOrigin = 'https://soaptank-pr-12.wijma.cloud';
    const own = world({ login: false });
    expect((await own.send({}, { Origin: previewOrigin })).status).toBe(201);
    const other = world({ login: false, hostname: 'soaptank-pr-13.wijma.cloud' });
    expect((await other.send({}, { Origin: previewOrigin })).status).toBe(403);
    expect(other.github()).toHaveLength(0);
  });

  test('it is asked before the rate limit counts anything', async () => {
    const w = world({ turnstile: false });
    for (let i = 0; i < 5; i++) expect((await w.send()).status).toBe(403);
  });
});

describe('the rate limit (decisions 86, 111 and 112)', () => {
  test('the limits are 10 an hour per address and 50 a day (decision 111)', () => {
    expect(FEEDBACK_PER_ADDRESS_PER_HOUR).toBe(10);
    expect(FEEDBACK_PER_DAY).toBe(50);
  });

  test('the 11th report from one address in an hour is 429; the 10th passes', async () => {
    const w = world();
    for (let i = 0; i < FEEDBACK_PER_ADDRESS_PER_HOUR; i++)
      expect((await w.send()).status).toBe(201);
    const next = await w.send();
    expect(next.status).toBe(429);
    expect(w.github()).toHaveLength(FEEDBACK_PER_ADDRESS_PER_HOUR);
    // Another address is not held back by it.
    expect((await w.send({}, {}, '198.51.100.1')).status).toBe(201);
  });

  test('after the hour the same address may report again', async () => {
    const w = world();
    for (let i = 0; i < FEEDBACK_PER_ADDRESS_PER_HOUR; i++) await w.send();
    expect((await w.send()).status).toBe(429);
    w.advance(HOUR + 1);
    expect((await w.send()).status).toBe(201);
  });

  /** Rows already counted, as if sent: `hash` is the address key, `age` how long ago. */
  const seed = (w: ReturnType<typeof world>, n: number, hash: string, age = 0) =>
    w.connection.db
      .insert(feedbackHits)
      .values(Array.from({ length: n }, () => ({ addressHash: hash, createdAt: NOW - age })))
      .run();

  const PREVIEW = { Origin: 'https://soaptank-pr-12.wijma.cloud' };

  test('a preview (no login, no flag) shares one counter, with double the numbers: 20 an hour (decisions 112 and 198)', async () => {
    expect(PREVIEW_FEEDBACK_PER_ADDRESS_PER_HOUR).toBe(20);
    expect(PREVIEW_FEEDBACK_PER_DAY).toBe(100);
    const w = world({ login: false });
    // 19 reports already in the shared hourly counter: the 20th passes, the 21st is 429.
    seed(w, 19, hashAddress(SECRETS.hashSecret, FEEDBACK_SHARED_KEY));
    expect((await w.send({}, PREVIEW, '192.0.2.1')).status).toBe(201);
    expect((await w.send({}, PREVIEW, '198.51.100.77')).status).toBe(429);
    w.advance(HOUR + 1);
    expect((await w.send({}, PREVIEW, '198.51.100.77')).status).toBe(201);
  });

  test('a preview with the flag counts each address on its own, from CF-Connecting-IP (decision 197)', async () => {
    const w = world({ login: false, behind: true });
    seed(w, 19, hashAddress(SECRETS.hashSecret, '192.0.2.1'));
    expect((await w.send({}, PREVIEW, '192.0.2.1')).status).toBe(201);
    expect((await w.send({}, PREVIEW, '192.0.2.1')).status).toBe(429);
    // Another player is not held back by it, and has the same 20 of their own.
    expect((await w.send({}, PREVIEW, '198.51.100.77')).status).toBe(201);
    const keys = w.connection.db.select().from(feedbackHits).all();
    expect(
      keys.some((row) => row.addressHash === hashAddress(SECRETS.hashSecret, FEEDBACK_SHARED_KEY)),
    ).toBe(false);
    // The address goes on to Turnstile, as in the release.
    expect((w.turnstile()[0]!.init.body as URLSearchParams).get('remoteip')).toBe('192.0.2.1');
  });

  test('a preview with the flag and no header falls back to the connection, then to one key', async () => {
    const w = world({ login: false, behind: true, hostname: 'soaptank-pr-12.wijma.cloud' });
    const response = await w.app.request('/api/feedback', {
      method: 'POST',
      body: (() => {
        const form = new FormData();
        form.set('message', 'Hello');
        form.set('details', '{}');
        form.set('turnstileToken', 'token-ok');
        return form;
      })(),
      headers: { Origin: PREVIEW.Origin },
    });
    expect(response.status).toBe(201);
    const [row] = w.connection.db.select().from(feedbackHits).all();
    expect(row!.addressHash).toBe(hashAddress(SECRETS.hashSecret, 'unknown'));
  });

  test('a preview is held to 100 a day in total (decision 198)', async () => {
    const w = world({ login: false, behind: true });
    // 99 reports over the last day, none in the last hour: the 100th passes, the 101st is 429.
    seed(w, 99, 'other-hours', HOUR + 1);
    expect((await w.send({}, PREVIEW)).status).toBe(201);
    expect((await w.send({}, PREVIEW)).status).toBe(429);
    expect(w.github()).toHaveLength(1);
  });

  test('the release origin keeps 10 an hour and 50 a day, also without a login (decision 198)', async () => {
    const hourly = world({ login: false });
    seed(hourly, 10, hashAddress(SECRETS.hashSecret, FEEDBACK_SHARED_KEY));
    expect((await hourly.send()).status).toBe(429);
    const daily = world({ login: false, behind: true });
    seed(daily, 50, 'other-hours', HOUR + 1);
    expect((await daily.send()).status).toBe(429);
  });

  test('a preview origin sent to a server with a login (the release) gets 10 and 50, also when the flag is set (decision 198)', async () => {
    const hourly = world({ behind: true });
    seed(hourly, 10, hashAddress(SECRETS.hashSecret, '192.0.2.1'));
    expect((await hourly.send({}, PREVIEW, '192.0.2.1')).status).toBe(429);
    const daily = world();
    seed(daily, 50, 'other-hours', HOUR + 1);
    expect((await daily.send({}, PREVIEW, '192.0.2.2')).status).toBe(429);
    // The login's own flag wins over the separate one.
    const own = world({ behind: false });
    expect((await own.send({}, PREVIEW, '192.0.2.1')).status).toBe(201);
    const [row] = own.connection.db.select().from(feedbackHits).all();
    expect(row!.addressHash).toBe(hashAddress(SECRETS.hashSecret, '192.0.2.1'));
  });

  test('the shared hourly counter does not lift the daily total of 50', async () => {
    const w = world({ login: false });
    for (let hour = 0; hour < FEEDBACK_PER_DAY / FEEDBACK_PER_ADDRESS_PER_HOUR; hour++) {
      for (let i = 0; i < FEEDBACK_PER_ADDRESS_PER_HOUR; i++)
        expect((await w.send()).status).toBe(201);
      w.advance(HOUR + 1);
    }
    // 50 reports in under a day, a new hour: the daily total says no.
    expect((await w.send()).status).toBe(429);
    w.advance(DAY);
    expect((await w.send()).status).toBe(201);
  });

  test('behind Cloudflare each address counts on its own, and the shared key is not used', async () => {
    const w = world();
    await w.send({}, {}, '192.0.2.1');
    const [row] = w.connection.db.select().from(feedbackHits).all();
    expect(row!.addressHash).toBe(hashAddress(SECRETS.hashSecret, '192.0.2.1'));
    expect(row!.addressHash).not.toBe(hashAddress(SECRETS.hashSecret, FEEDBACK_SHARED_KEY));
  });

  test('the 51st report of a day is 429, whoever sends it; the 50th passes', async () => {
    const w = world();
    for (let i = 0; i < FEEDBACK_PER_DAY; i++)
      expect((await w.send({}, {}, `192.0.2.${i + 1}`)).status).toBe(201);
    const response = await w.send({}, {}, '192.0.2.200');
    expect(response.status).toBe(429);
    expect(w.github()).toHaveLength(FEEDBACK_PER_DAY);
    w.advance(DAY + 1);
    expect((await w.send({}, {}, '192.0.2.200')).status).toBe(201);
  });

  test('rows older than 24 hours are dropped on the next insert', async () => {
    const w = world();
    await w.send({}, {}, '192.0.2.1');
    await w.send({}, {}, '192.0.2.2');
    expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(2);
    w.advance(DAY + 1);
    await w.send({}, {}, '192.0.2.3');
    const rows = w.connection.db.select().from(feedbackHits).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.createdAt).toBe(NOW + DAY + 1);
  });

  test('the stored address is a keyed hash, never the address', async () => {
    const w = world();
    await w.send({}, {}, '203.0.113.7');
    const rows = w.connection.db.select().from(feedbackHits).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.addressHash).toBe(hashAddress(SECRETS.hashSecret, '203.0.113.7'));
    expect(rows[0]!.addressHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]!.addressHash).not.toContain('203.0.113.7');
    expect(rows[0]!.addressHash).not.toBe(hashAddress('another secret', '203.0.113.7'));
  });

  // Changed on purpose (review of #406): a report GitHub refuses used to keep its hit (length 1);
  // now it gives the hit back, since no issue was made. Changed again (fourth review of #406):
  // 'throw' moved from this loop to the next test, which keeps the hit. Changed again (third review
  // of #409): 'error', a 500, moved there too; only a clear refusal, a 4xx, gives the hit back.
  test('a report that GitHub clearly refuses (4xx) gives its hit back', async () => {
    for (const github of ['refuse'] as const) {
      const w = world({ github });
      expect((await w.send()).status).toBe(502);
      expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(0);
      // More refusals than the hourly limit still do not use it up.
      for (let i = 0; i < FEEDBACK_PER_ADDRESS_PER_HOUR; i++)
        expect((await w.send()).status).toBe(502);
      expect(w.github()).toHaveLength(FEEDBACK_PER_ADDRESS_PER_HOUR + 1);
    }
  });

  test('a report whose GitHub answer is lost or a 5xx keeps its hit, as the issue may exist', async () => {
    for (const github of ['throw', 'timeout', 'truncated', 'error', 'gateway'] as const) {
      const w = world({ github });
      const response = await w.send();
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: 'github_failed' });
      expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(1);
      // Retries count, so they stop at the hourly limit.
      for (let i = 1; i < FEEDBACK_PER_ADDRESS_PER_HOUR; i++)
        expect((await w.send()).status).toBe(502);
      expect((await w.send()).status).toBe(429);
      expect(w.github()).toHaveLength(FEEDBACK_PER_ADDRESS_PER_HOUR);
    }
  });

  test('a refused issue gives back only its own hit, not earlier ones', async () => {
    // The fake reads `github` on each call, so it can start refusing halfway.
    const options: { github: 'ok' | 'refuse' } = { github: 'ok' };
    const w = world(options);
    expect((await w.send({}, {}, '192.0.2.1')).status).toBe(201);
    expect((await w.send({}, {}, '192.0.2.2')).status).toBe(201);
    options.github = 'refuse';
    expect((await w.send({}, {}, '192.0.2.1')).status).toBe(502);
    const rows = w.connection.db.select().from(feedbackHits).all();
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.addressHash)).toEqual([
      hashAddress(SECRETS.hashSecret, '192.0.2.1'),
      hashAddress(SECRETS.hashSecret, '192.0.2.2'),
    ]);
  });

  test('an IPv6 address counts by its /64, the key the login and use-report limits use', async () => {
    const w = world();
    // Ten reports from ten addresses of one /64: the eleventh, from yet another, is 429.
    for (let i = 1; i <= FEEDBACK_PER_ADDRESS_PER_HOUR; i++)
      expect((await w.send({}, {}, `2001:db8:1:2::${i.toString(16)}`)).status).toBe(201);
    expect((await w.send({}, {}, '2001:db8:1:2:ffff:ffff:ffff:ffff')).status).toBe(429);
    // Another /64 counts on its own.
    expect((await w.send({}, {}, '2001:db8:1:3::1')).status).toBe(201);
    const rows = w.connection.db.select().from(feedbackHits).all();
    expect(rows[0]!.addressHash).toBe(hashAddress(SECRETS.hashSecret, '2001:0db8:0001:0002::/64'));
    expect(rows[0]!.addressHash).not.toBe(hashAddress(SECRETS.hashSecret, '2001:db8:1:2::1'));
    // An IPv4-mapped address is its IPv4 address.
    const v4 = world();
    await v4.send({}, {}, '::ffff:192.0.2.9');
    const [row] = v4.connection.db.select().from(feedbackHits).all();
    expect(row!.addressHash).toBe(hashAddress(SECRETS.hashSecret, '192.0.2.9'));
  });
});

describe('the issue', () => {
  test('a report becomes an issue in the feedback repository and answers its number', async () => {
    const w = world();
    const response = await w.send();
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ issue: 42 });
    const call = w.github()[0]!;
    expect(call.url).toBe(`https://api.github.com/repos/${SECRETS.repository}/issues`);
    expect((call.init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${SECRETS.githubToken}`,
    );
    const issue = w.issue();
    expect(issue.title).toBe('From the game: The pause button is hidden.');
    // Changed: every issue now carries its kind and version too (decision 113).
    expect(issue.labels).toEqual(['from-game', 'release', 'v1.2.3']);
    expect(issue.body).toContain('> The pause button is hidden.');
    expect(issue.body).toContain('```json\n{\n  "build": {\n    "version": "1.2.3"\n  }\n}\n```');
    expect(issue.body).not.toContain('github.com/ianwijma/soaptank/pull');
  });

  test('the message is sanitised: no HTML, no mention, no reference', async () => {
    const w = world();
    await w.send({ message: 'Hi <b>@user</b> see #12 <script>alert(1)</script> and a < b' });
    const { body } = w.issue();
    expect(body).not.toContain('<b>');
    expect(body).not.toContain('<script>');
    expect(body).not.toContain('<');
    expect(body).not.toMatch(/@user/);
    expect(body).not.toMatch(/#12/);
    expect(body).toContain('@​user');
    expect(body).toContain('#​12');
    expect(sanitiseMessage('a@b')).toBe('a@​b');
  });

  test('every line of a multi-line message stays inside the quote', async () => {
    const w = world();
    await w.send({ message: 'first\n\n# heading\n- item' });
    const { body, title } = w.issue();
    // The message is a quoted code block: the quote opens before it and closes after it.
    expect(body.startsWith('> ```text\n> first\n>\n> # heading\n> - item\n> ```\n\n')).toBe(true);
    expect(title).toBe('From the game: first');
  });

  test('links, images and HTML in the message are shown as text, not rendered', async () => {
    const w = world();
    const text = [
      '[click me](https://evil.example/phish)',
      '![pixel](https://evil.example/track.png)',
      '<a href="https://evil.example">x</a> <img src=x onerror=1>',
      'see https://evil.example and ianwijma/soaptank#12 and [ref]: https://evil.example',
      '@octocat @ianwijma',
    ].join('\n');
    await w.send({ message: text });
    const lines = (w.issue().body as string).split('\n');
    const close = lines.indexOf('> ```', 1);
    // Everything of the message sits between the opening and the closing fence.
    expect(lines[0]).toBe('> ```text');
    expect(close).toBeGreaterThan(0);
    const inside = lines.slice(1, close);
    expect(inside.every((line) => line === '>' || line.startsWith('> '))).toBe(true);
    expect(inside.join('\n')).toContain('[click me](https://evil.example/phish)');
    expect(inside.join('\n')).toContain('![pixel](https://evil.example/track.png)');
    // No HTML tag survives, and a mention or reference is broken so it notifies nobody.
    expect(inside.join('\n')).not.toContain('<');
    expect(inside.join('\n')).not.toMatch(/@octocat|@ianwijma|#12/);
    // Nothing of the message is outside the block.
    const outside = lines.slice(close + 1).join('\n');
    expect(outside).not.toContain('evil.example');
    expect(outside).not.toContain('click me');
  });

  test('the fence is longer than any run of backticks in the message', async () => {
    for (const [message, fence] of [
      ['plain', '```'],
      ['a ``` b', '````'],
      ['a ````` b ` c', '``````'],
      ['```\n[x](https://evil.example)\n```', '````'],
    ] as const) {
      const w = world();
      await w.send({ message });
      const lines = (w.issue().body as string).split('\n');
      expect(lines[0]).toBe(`> ${fence}text`);
      // Only the closing fence of the same length ends the block; no inner line can.
      const closing = lines.findIndex((line, index) => index > 0 && line === `> ${fence}`);
      expect(closing).toBeGreaterThan(0);
      for (const line of lines.slice(1, closing))
        expect(line.replace(/^> ?/, '').startsWith(fence)).toBe(false);
      expect(lines.slice(closing + 1).join('\n')).not.toContain('evil.example');
    }
  });

  test('the title cuts the first line to 60 characters', async () => {
    const w = world();
    await w.send({ message: `${'a'.repeat(100)}\nsecond line` });
    expect(w.issue().title).toBe(`From the game: ${'a'.repeat(60)}`);
  });

  test('details cannot close their own code block', async () => {
    const w = world();
    await w.send({ details: JSON.stringify({ note: '```\n<img src=x onerror=1>\n```' }) });
    const { body } = w.issue();
    const fences = body.split('\n').filter((line: string) => line.startsWith('```'));
    expect(fences).toEqual(['```json', '```']);
  });

  // Changed on purpose (review of #406): the details' previewPr used to give the labels
  // `preview` and `pr-123` and the PR link; a client could make up any number of labels that way.
  // Now only the allowed Origin says which preview a report is from; the value stays in the body.
  test("the details' previewPr makes no label and no link: it stays in the body only", async () => {
    const w = world();
    await w.send({ details: JSON.stringify({ build: { previewPr: 123 } }) });
    const issue = w.issue();
    expect(issue.labels).toEqual(['from-game', 'release']);
    expect(issue.body).not.toContain('https://github.com/ianwijma/soaptank/pull/123');
    expect(issue.body).toContain('"previewPr": 123');
  });

  test('a preview origin gives the label and link, whatever previewPr the details claim', async () => {
    const w = world({ login: false });
    await w.send(
      { details: JSON.stringify({ build: { previewPr: 999 } }) },
      { Origin: 'https://soaptank-pr-12.wijma.cloud' },
    );
    const issue = w.issue();
    expect(issue.labels).toEqual(['from-game', 'preview', 'pr-12']);
    expect(issue.body).toContain('https://github.com/ianwijma/soaptank/pull/12');
    expect(issue.body).not.toContain('/pull/999');
  });

  test('a preview is labelled and linked, from the origin host', async () => {
    // A preview has no login: the app is built without one.
    const w = world({ login: false });
    const previewOrigin = 'https://soaptank-pr-77.wijma.cloud';
    const response = await w.send(
      { details: JSON.stringify({ build: { previewPr: 'nope' } }) },
      { Origin: previewOrigin },
    );
    expect(response.status).toBe(201);
    expect(response.headers.get('access-control-allow-origin')).toBe(previewOrigin);
    const issue = w.issue();
    expect(issue.labels).toEqual(['from-game', 'preview', 'pr-77']);
    expect(issue.body).toContain('https://github.com/ianwijma/soaptank/pull/77');
  });

  test('a previewPr that is not a positive whole number is ignored', async () => {
    const w = world();
    await w.send({ details: JSON.stringify({ build: { previewPr: -3 } }) });
    expect(w.issue().labels).toEqual(['from-game', 'release']);
    await w.send({ details: JSON.stringify({ build: { previewPr: 1.5 } }) }, {}, '198.51.100.2');
    expect(JSON.parse(String(w.github()[1]!.init.body)).labels).toEqual(['from-game', 'release']);
  });

  test('a release is labelled from-game, release and its version, and has no PR link', async () => {
    const w = world({ version: '2.0.1' });
    await w.send({ details: JSON.stringify({ build: { version: '2.0.1', release: true } }) });
    expect(w.issue().labels).toEqual(['from-game', 'release', 'v2.0.1']);
    expect(w.issue().body).not.toContain('/pull/');
  });

  // Changed on purpose (review of #406): 'v2.0.1' and '3.4.5-rc.1' used to give the labels
  // 'v2.0.1' and 'v3.4.5-rc.1'. A version is now a plain x.y.z, with no prefix and no tail.
  test('the version label is a plain x.y.z with one "v"; a prefix or a pre-release tail gets none', async () => {
    for (const [version, label] of [
      ['v2.0.1', null],
      ['0.1.1', 'v0.1.1'],
      ['3.4.5-rc.1', null],
    ] as const) {
      // The backend runs the same version without the prefix or tail.
      const w = world({ version: version.replace(/^v/, '').replace(/-.*$/, '') });
      await w.send({ details: JSON.stringify({ build: { version } }) });
      expect(w.issue().labels).toEqual(['from-game', 'release', ...(label ? [label] : [])]);
    }
  });

  test("a version becomes a label only when it is the backend's own; the body keeps it either way", async () => {
    // An old cached game, a made-up version: no label.
    for (const version of ['1.2.4', '0.0.1', '99.99.99', '1.2.30']) {
      const w = world({ version: '1.2.3' });
      await w.send({ details: JSON.stringify({ build: { version } }) });
      expect(w.issue().labels).toEqual(['from-game', 'release']);
      expect(w.issue().body).toContain(`"version": "${version}"`);
    }
    // A backend with a version that is not plain labels nothing, not even a matching report.
    const rc = world({ version: '1.3.0-rc.0' });
    await rc.send({ details: JSON.stringify({ build: { version: '1.3.0-rc.0' } }) });
    expect(rc.issue().labels).toEqual(['from-game', 'release']);
  });

  test("the backend's own version is package.json's", async () => {
    const { default: packageJson } = await import('../../package.json');
    expect(SERVER_VERSION).toBe(packageJson.version);
    // Without an injected version, a report of that version gets it as its label.
    expect(feedbackIssue('x', { build: { version: SERVER_VERSION } }, GAME).labels).toEqual([
      'from-game',
      'release',
      `v${SERVER_VERSION}`,
    ]);
  });

  test('a version that is not a plain version gets no version label, and no free text becomes a label', async () => {
    for (const version of [
      'bug, urgent',
      'v1.2',
      'latest',
      'v1.2.3\nsecurity',
      '1.2.3-' + 'x'.repeat(40),
      '',
      42,
      null,
      'v1.2.3',
      ' 1.2.3',
      '1.2.3 ',
      '1.2.3-rc.1',
      '1.2.3+build.5',
      'x1.2.3',
      '1.2.3.4',
      '01.2.3x',
    ]) {
      const w = world();
      await w.send({ details: JSON.stringify({ build: { version }, labels: ['admin'] }) });
      expect(w.issue().labels).toEqual(['from-game', 'release']);
    }
    // No build note at all: the same.
    const w = world();
    await w.send({ details: '{}' });
    expect(w.issue().labels).toEqual(['from-game', 'release']);
  });

  test('a preview takes pr-<n> and not the build version', async () => {
    const w = world({ login: false });
    await w.send(
      { details: JSON.stringify({ build: { version: '2.0.1', previewPr: 5 } }) },
      { Origin: 'https://soaptank-pr-5.wijma.cloud' },
    );
    expect(w.issue().labels).toEqual(['from-game', 'preview', 'pr-5']);
  });

  test('the category label is bug, idea, other or performance, after the version', async () => {
    for (const category of ['bug', 'idea', 'other', 'performance']) {
      const w = world();
      expect((await w.send({ category })).status).toBe(201);
      expect(w.issue().labels).toEqual(['from-game', 'release', 'v1.2.3', category]);
    }
    const w = world({ login: false });
    await w.send({ category: 'idea' }, { Origin: 'https://soaptank-pr-8.wijma.cloud' });
    expect(w.issue().labels).toEqual(['from-game', 'preview', 'pr-8', 'idea']);
  });

  test('without a category there is no category label', async () => {
    const w = world();
    expect((await w.send()).status).toBe(201);
    expect(w.issue().labels).toEqual(['from-game', 'release', 'v1.2.3']);
  });

  test('a category that is not bug, idea, other or performance is 400, counts nothing and calls nothing', async () => {
    const w = world();
    for (const category of ['Bug', 'BUG', 'bug ', 'feature', '', 'bug,idea', 'security', '{}']) {
      const response = await w.send({ category });
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe('bad_body');
    }
    expect(w.calls).toEqual([]);
    expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(0);
  });

  test('every label is at most 50 characters and holds no comma or line break', () => {
    const issue = feedbackIssue(
      'x',
      { build: { version: '1.2.3-' + 'a'.repeat(20) } },
      'https://soaptank.wijma.cloud',
      'bug',
    );
    for (const label of issue.labels) {
      expect(Array.from(label).length).toBeLessThanOrEqual(50);
      expect(label).not.toMatch(/[,\r\n]/);
    }
    const huge = feedbackIssue(
      'x',
      { build: { previewPr: Number.MAX_SAFE_INTEGER } },
      'https://soaptank.wijma.cloud',
    );
    // Changed on purpose (review of #406): this used to be
    // ['from-game', 'preview', `pr-${Number.MAX_SAFE_INTEGER}`]; the details no longer make labels.
    expect(huge.labels).toEqual(['from-game', 'release']);
    // The largest preview the origin allows: nine digits.
    const largest = feedbackIssue('x', {}, 'https://soaptank-pr-999999999.wijma.cloud', 'bug');
    expect(largest.labels).toEqual(['from-game', 'preview', 'pr-999999999', 'bug']);
  });

  test('GitHub refusing the issue is 502 and nothing about the token is answered', async () => {
    const w = world({ github: 'refuse' });
    const response = await w.send();
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: 'github_failed' });
    expect(text).not.toContain(SECRETS.githubToken);
  });

  test('GitHub not answering is 502 too', async () => {
    const w = world({ github: 'throw' });
    expect((await w.send()).status).toBe(502);
  });
});

/** Real pictures, made by sharp (a dev dependency already used by the tests and tools). */
const picture = (width: number, height: number, alpha = false) =>
  sharp({
    create: {
      width,
      height,
      channels: alpha ? 4 : 3,
      background: { r: 40, g: 120, b: 200, alpha: 0.5 },
    },
  });
const toBytes = (buffer: Buffer): Uint8Array<ArrayBuffer> => Uint8Array.from(buffer);
/** Lossy WebP (`VP8 `), lossless (`VP8L`), extended with alpha (`VP8X`), and a JPEG. */
const WEBP_LOSSY = toBytes(await picture(48, 32).webp().toBuffer());
const WEBP_LOSSLESS = toBytes(await picture(48, 32).webp({ lossless: true }).toBuffer());
const WEBP_ALPHA = toBytes(await picture(48, 32, true).webp().toBuffer());
const JPEG_BYTES = toBytes(await picture(48, 32).jpeg().toBuffer());
const webp = () => new Blob([WEBP_LOSSY]);
const jpeg = () => new Blob([JPEG_BYTES]);
/** Only the first bytes of a WebP (`RIFF`, size, `WEBP`), padded to `size`: no picture in it. */
function fakeWebp(size = 64): Blob {
  const bytes = new Uint8Array(size);
  bytes.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  return new Blob([bytes]);
}
function gzipped(data: Uint8Array<ArrayBuffer> | string): Blob {
  return new Blob([Bun.gzipSync(typeof data === 'string' ? new TextEncoder().encode(data) : data)]);
}
const PROFILE = () => gzipped(JSON.stringify({ slot: 1, tanks: ['a'] }));
const RUN = () => gzipped(JSON.stringify({ level: 3 }));
/** A performance recording as `perf-report.ts` writes it; `extra` pads it to a size. */
const performanceReport = (extra = '') => ({
  format: 'soaptank-perf',
  version: 1,
  build: { version: '1.2.3' },
  startedAt: '2026-12-20T10:00:00.000Z',
  durationMs: 1000,
  device: { userAgent: 'test' },
  start: { depth: 0, level: 1, cheatsUsed: [] },
  end: { depth: 1, level: 1, cheatsUsed: [] },
  summary: { frames: 2, fpsAvg: 60 },
  frameTimesMs: [16.6, 16.7],
  samples: [{ t: 250, fps: 60 }],
  ...(extra ? { extra } : {}),
});
const PERFORMANCE = () => gzipped(JSON.stringify(performanceReport()));
/** The fake GitHub makes issue 42: its files go in `attachments/42/` (decision 122). */
const FOLDER = 'attachments/42/';

describe('attachments (level 2, decisions 4, 6 and 22)', () => {
  test('the issue is made first, then the files go in one commit under its number, then the issue links them (decision 122)', async () => {
    const w = world();
    const screenshot = webp();
    const response = await w.sendFiles([
      ['screenshot', screenshot],
      ['profile', PROFILE()],
      ['run', RUN()],
    ]);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ issue: 42 });
    // Changed on purpose: the order was files first, then the issue.
    expect(w.order()).toEqual([
      'POST issues',
      'POST git/blobs',
      'POST git/blobs',
      'POST git/blobs',
      'GET git/ref/heads/attachments',
      `GET git/commits/${(0xc0).toString(16).padStart(40, '0')}`,
      'POST git/trees',
      'POST git/commits',
      'PATCH git/refs/heads/attachments',
      'PATCH issues/42',
    ]);
    expect(w.git()).toEqual([
      'POST blobs',
      'POST blobs',
      'POST blobs',
      'GET ref/heads/attachments',
      `GET commits/${(0xc0).toString(16).padStart(40, '0')}`,
      'POST trees',
      'POST commits',
      'PATCH refs/heads/attachments',
    ]);
    const message = JSON.parse(
      String(w.calls.find((c) => c.url.endsWith('/git/commits'))!.init.body),
    ).message;
    expect(message).toBe('Files of feedback issue 42');
    const blob = w.calls.find((call) => call.url.endsWith('/git/blobs'))!;
    expect(JSON.parse(String(blob.init.body))).toEqual({
      content: Buffer.from(await screenshot.arrayBuffer()).toString('base64'),
      encoding: 'base64',
    });
    const tree = JSON.parse(String(w.calls.find((c) => c.url.endsWith('/git/trees'))!.init.body));
    expect(tree.base_tree).toBe((0x70).toString(16).padStart(40, '0'));
    const paths: string[] = tree.tree.map((entry: { path: string }) => entry.path);
    expect(paths.map((path) => path.split('/').pop())).toEqual([
      'screenshot.webp',
      'profile.json.gz',
      'run.json.gz',
    ]);
    for (const path of paths) expect(path).toStartWith(FOLDER);
    expect(new Set(paths.map((path) => path.split('/').slice(0, -1).join('/'))).size).toBe(1);
    const patch = w.calls.find((call) => call.url.endsWith('/git/refs/heads/attachments'))!;
    expect(JSON.parse(String(patch.init.body)).force).toBe(false);

    // The issue is made before the files exist: it names them and says where they will be.
    const first = w.issue().body as string;
    expect(first).toContain('Files sent: screenshot.webp, profile.json.gz, run.json.gz.');
    expect(first).toContain("the folder named after this issue's number");
    expect(first).not.toContain('/blob/attachments/');
    // Changed on purpose: the links are in the edit, not in the first body.
    const edit = w.edit()!;
    expect(edit.url).toBe(`https://api.github.com/repos/${SECRETS.repository}/issues/42`);
    expect(Object.keys(edit)).toEqual(['url', 'body']);
    const body = edit.body as string;
    const base = `https://github.com/${SECRETS.repository}/blob/attachments/`;
    expect(body).toContain(`![Screenshot](${base}${paths[0]}?raw=true)`);
    for (const path of paths) expect(body).toContain(`(${base}${path})`);
    expect(body).not.toContain('Not sent');
    expect(body).not.toContain('could not be stored');
    // The message comes first, the files before the details.
    expect(body.indexOf('**Attachments**')).toBeGreaterThan(body.indexOf('pause button'));
    expect(body.indexOf('**Attachments**')).toBeLessThan(body.indexOf('```json'));
    expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(1);
  });

  test('each kind alone is accepted; a JPEG screenshot is named .jpg; the rest are "not sent"', async () => {
    for (const [field, blob, name] of [
      ['screenshot', jpeg(), 'screenshot.jpg'],
      ['screenshot', webp(), 'screenshot.webp'],
      ['screenshot', new Blob([WEBP_LOSSLESS]), 'screenshot.webp'],
      ['screenshot', new Blob([WEBP_ALPHA]), 'screenshot.webp'],
      ['profile', PROFILE(), 'profile.json.gz'],
      ['run', RUN(), 'run.json.gz'],
    ] as const) {
      const w = world();
      expect((await w.sendFiles([[field, blob]])).status).toBe(201);
      const tree = JSON.parse(String(w.calls.find((c) => c.url.endsWith('/git/trees'))!.init.body));
      expect(tree.tree).toHaveLength(1);
      expect(tree.tree[0].path).toBe(`${FOLDER}${name}`);
      // Changed on purpose: the links are in the edit of the issue.
      const { body } = w.edit()!;
      expect(body).toContain(`/${name})`);
      expect(body.includes('![Screenshot]')).toBe(field === 'screenshot');
      const missing = ['screenshot', 'profile', 'run'].filter((kind) => kind !== field);
      expect(body).toContain(`Not sent: ${missing.join(', ')}.`);
    }
  });

  test('the game details list the files left out and why; the "Not sent" line points there, not naming them twice (decision 130)', async () => {
    const details = (leftOut: unknown) =>
      JSON.stringify({ build: { version: '1.2.3' }, files: { leftOut } });
    // The list names exactly the files the backend did not get: the line points to it.
    let w = world();
    const listed = [
      { file: 'profile', reason: 'too-large' },
      { file: 'run', reason: 'none' },
    ];
    expect((await w.sendFiles([['screenshot', webp()]], { details: details(listed) })).status).toBe(
      201,
    );
    for (const body of [w.issue().body as string, w.edit()!.body as string]) {
      expect(body).toContain(
        'Not sent: see `files.leftOut` in the game details for which files and why.',
      );
      expect(body).not.toContain('Not sent: profile');
      // The details themselves carry the list, reasons and all.
      expect(body).toContain('"reason": "too-large"');
    }
    // A list that does not match what came, or none at all: the backend names what it did not get.
    for (const leftOut of [[{ file: 'run', reason: 'none' }], undefined, 'x']) {
      w = world();
      expect(
        (
          await w.sendFiles([['screenshot', webp()]], {
            details:
              leftOut === undefined
                ? JSON.stringify({ build: { version: '1.2.3' } })
                : details(leftOut),
          })
        ).status,
      ).toBe(201);
      expect(w.edit()!.body).toContain('Not sent: profile, run.');
      expect(w.edit()!.body).not.toContain('files.leftOut');
    }
    // No file sent at all: no attachments part, and the details still list them.
    w = world();
    const none = [
      { file: 'screenshot', reason: 'cannot-encode' },
      { file: 'profile', reason: 'cannot-zip' },
      { file: 'run', reason: 'none' },
    ];
    expect((await w.send({ details: details(none) })).status).toBe(201);
    const body = w.issue().body as string;
    expect(body).not.toContain('**Attachments**');
    expect(body).not.toContain('Not sent');
    expect(body).toContain('"reason": "cannot-zip"');
  });

  test('a screenshot has no side limit in pixels: a valid picture over 4,096 px is accepted (decision 124)', async () => {
    const wide = 5000;
    for (const [bytes, name] of [
      [toBytes(await picture(wide, 8).jpeg().toBuffer()), 'screenshot.jpg'],
      [toBytes(await picture(wide, 8).webp().toBuffer()), 'screenshot.webp'],
      [toBytes(await picture(8, wide).webp({ lossless: true }).toBuffer()), 'screenshot.webp'],
      [toBytes(await picture(wide, 8, true).webp().toBuffer()), 'screenshot.webp'],
    ] as const) {
      // Only the file size limit applies, and these pictures are far below it.
      expect(bytes.length).toBeLessThan(MAX_SCREENSHOT_BYTES);
      const w = world();
      expect((await w.sendFiles([['screenshot', new Blob([bytes])]])).status).toBe(201);
      const tree = JSON.parse(String(w.calls.find((c) => c.url.endsWith('/git/trees'))!.init.body));
      expect(tree.tree[0].path).toBe(`${FOLDER}${name}`);
    }
  });

  test('the client type and file name are ignored: the bytes decide', async () => {
    const w = world();
    const claimed = new Blob([await PROFILE().arrayBuffer()], { type: 'image/webp' });
    expect((await w.sendFiles([['screenshot', claimed]])).status).toBe(400);
    const pictureAsSave = new Blob([await webp().arrayBuffer()], { type: 'application/gzip' });
    expect((await w.sendFiles([['profile', pictureAsSave]])).status).toBe(400);
    expect(w.calls).toEqual([]);
  });

  test('a screenshot that only starts like a picture, or is not whole, is refused before anything counts', async () => {
    const patched = (bytes: Uint8Array<ArrayBuffer>, at: number, values: number[]) => {
      const copy = bytes.slice();
      copy.set(values, at);
      return copy;
    };
    const frame = JPEG_BYTES.findIndex(
      (byte, i) => byte === 0xff && (JPEG_BYTES[i + 1] === 0xc0 || JPEG_BYTES[i + 1] === 0xc2),
    );
    expect(frame).toBeGreaterThan(0);
    const fakeJpeg = new Uint8Array(64);
    fakeJpeg.set([0xff, 0xd8, 0xff, 0xe0]);
    // A 30-byte WebP whose `VP8 ` chunk is a 10-byte frame header naming 48 by 32 and nothing
    // else (third review of #409): the frame tag says a shown key frame with a first partition
    // of `partition` bytes, which the chunk does not hold.
    const headerOnlyWebp = (partition: number) => {
      const tag = 0x10 | (partition << 5);
      return new Uint8Array([
        ...[0x52, 0x49, 0x46, 0x46, 22, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
        ...[0x56, 0x50, 0x38, 0x20, 10, 0, 0, 0],
        ...[tag & 0xff, (tag >>> 8) & 0xff, tag >>> 16, 0x9d, 0x01, 0x2a, 48, 0, 32, 0],
      ]);
    };
    expect(headerOnlyWebp(0)).toHaveLength(30);
    // The real lossy WebP with its first partition claimed as the whole chunk: no coefficient
    // data would be left.
    const vp8 = WEBP_LOSSY.findIndex(
      (_, i) => String.fromCharCode(...WEBP_LOSSY.slice(i, i + 4)) === 'VP8 ',
    );
    const chunkSize = WEBP_LOSSY[vp8 + 4]! | (WEBP_LOSSY[vp8 + 5]! << 8);
    const wholeChunk = 0x10 | ((chunkSize - 10) << 5);
    // A JPEG of headers alone: a frame of 8 by 8, a scan of its one component, one byte, the end.
    // No quantisation or Huffman table, so no picture.
    const headerOnlyJpeg = new Uint8Array([
      ...[0xff, 0xd8],
      ...[0xff, 0xc0, 0, 11, 8, 0, 8, 0, 8, 1, 1, 0x11, 0],
      ...[0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0],
      ...[0x00],
      ...[0xff, 0xd9],
    ]);
    // The real JPEG with its scan header claiming more components than the frame has.
    const scan = JPEG_BYTES.findIndex((byte, i) => byte === 0xff && JPEG_BYTES[i + 1] === 0xda);
    expect(scan).toBeGreaterThan(0);
    const cases: [string, Uint8Array<ArrayBuffer>][] = [
      ['WebP signature only', new Uint8Array(await fakeWebp().arrayBuffer())],
      ['JPEG signature only', fakeJpeg],
      ['WebP cut in half', WEBP_LOSSY.slice(0, WEBP_LOSSY.length >> 1)],
      ['JPEG cut in half', JPEG_BYTES.slice(0, JPEG_BYTES.length >> 1)],
      ['WebP with a wrong RIFF size', patched(WEBP_LOSSY, 4, [0xff, 0xff, 0, 0])],
      ['VP8 without its start code', patched(WEBP_LOSSY, 23, [0, 0, 0])],
      ['JPEG of width 0', patched(JPEG_BYTES, frame + 7, [0, 0])],
      ['WebP of 30 bytes, a frame header and no frame data', headerOnlyWebp(0)],
      ['WebP of 30 bytes whose first partition is missing', headerOnlyWebp(15)],
      [
        'VP8 whose first partition fills the chunk',
        patched(WEBP_LOSSY, vp8 + 8, [
          wholeChunk & 0xff,
          (wholeChunk >>> 8) & 0xff,
          wholeChunk >>> 16,
        ]),
      ],
      ['JPEG of headers alone', headerOnlyJpeg],
      ['JPEG whose scan names more components than its frame', patched(JPEG_BYTES, scan + 4, [4])],
    ];
    for (const [, bytes] of cases) {
      const w = world();
      const response = await w.sendFiles([['screenshot', new Blob([bytes])]]);
      expect(response.status).toBe(400);
      expect((await response.json()).message).toBe('"screenshot" is a WebP or JPEG picture.');
      expect(w.calls).toEqual([]);
      expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(0);
    }
    // The fixtures that pass are real pictures: sharp decodes every pixel of them.
    for (const bytes of [WEBP_LOSSY, WEBP_LOSSLESS, WEBP_ALPHA, JPEG_BYTES]) {
      const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([48, 32]);
      expect(data.length).toBe(48 * 32 * info.channels);
    }
    // The refused WebP and JPEG of headers alone cannot be decoded either.
    for (const bytes of [headerOnlyWebp(0), headerOnlyJpeg])
      await expect(sharp(bytes).raw().toBuffer()).rejects.toThrow();
  });

  test('a body with more parts than the route knows is refused before it is parsed or counted', async () => {
    const w = world();
    // message, details, turnstileToken + category + four files = 8: accepted.
    const all: [string, Blob][] = [
      ['screenshot', webp()],
      ['profile', PROFILE()],
      ['run', RUN()],
      ['performance', PERFORMANCE()],
    ];
    expect((await w.sendFiles(all, { category: 'bug' })).status).toBe(201);
    const extra = world();
    const response = await extra.sendFiles(all, { category: 'bug', note: 'one too many' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'bad_body',
      message: `At most ${MAX_FEEDBACK_PARTS} parts.`,
    });
    const many = world();
    const fields = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`f${i}`, 'x']));
    expect((await many.send(fields)).status).toBe(400);
    for (const refused of [extra, many]) {
      expect(refused.calls).toEqual([]);
      expect(refused.connection.db.select().from(feedbackHits).all()).toHaveLength(0);
    }
  });

  test('a Content-Type with two boundary parameters is refused, so the part count cannot be dodged', async () => {
    // Third review of #409: the parser takes the first boundary and the raw count took the last,
    // so eight parts under the first counted as none. One part more than the limit is sent.
    const fields: [string, string][] = [
      ['message', 'The pause button is hidden.'],
      ['details', JSON.stringify({ build: { version: '1.2.3' } })],
      ['turnstileToken', 'token-ok'],
      ...Array.from({ length: MAX_FEEDBACK_PARTS + 1 - 3 }, (_, i): [string, string] => [
        `f${i}`,
        'x',
      ]),
    ];
    const body =
      fields
        .map(
          ([name, value]) =>
            `--REAL\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        )
        .join('') + '--REAL--\r\n';
    for (const type of [
      'multipart/form-data; boundary=REAL; boundary=FAKE',
      'multipart/form-data; boundary=REAL; boundary="FAKE"',
      'multipart/form-data; boundary=REAL; x-boundary=FAKE',
      'multipart/form-data; boundary=REAL; boundary=REAL',
    ]) {
      const w = world();
      const response = await w.app.request('/api/feedback', {
        method: 'POST',
        body,
        headers: { Origin: GAME, 'CF-Connecting-IP': '203.0.113.7', 'Content-Type': type },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: 'bad_body',
        message: 'The body is multipart/form-data.',
      });
      expect(w.calls).toEqual([]);
      expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(0);
    }
    // The same body under one boundary is counted and refused for its parts.
    const w = world();
    const response = await w.app.request('/api/feedback', {
      method: 'POST',
      body,
      headers: {
        Origin: GAME,
        'CF-Connecting-IP': '203.0.113.7',
        'Content-Type': 'multipart/form-data; boundary=REAL',
      },
    });
    expect(response.status).toBe(400);
    expect((await response.json()).message).toBe(`At most ${MAX_FEEDBACK_PARTS} parts.`);
    expect(w.calls).toEqual([]);
  });

  test('a body that is not multipart is refused', async () => {
    const w = world();
    for (const [type, body] of [
      ['application/json', JSON.stringify({ message: 'hi', details: {} })],
      ['application/x-www-form-urlencoded', 'message=hi&details=%7B%7D'],
      ['multipart/form-data', '--x\r\n'],
    ]) {
      const response = await w.app.request('/api/feedback', {
        method: 'POST',
        body: body,
        headers: { Origin: GAME, 'Content-Type': type },
      });
      expect(response.status).toBe(400);
    }
    expect(w.calls).toEqual([]);
  });

  test('a wrong kind, an oversize file, a zip bomb or too many files is refused before anything counts', async () => {
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])]);
    const cases: [number, [string, Blob][], Record<string, string>?][] = [
      [400, [['screenshot', png]]],
      [400, [['screenshot', new Blob([])]]],
      [400, [['profile', new Blob(['{"plain": "json, not gzipped"}'])]]],
      [400, [['run', gzipped('not json')]]],
      [400, [['run', new Blob([new Uint8Array([0x1f, 0x8b, 0x08, 0, 1, 2, 3])])]]],
      [413, [['screenshot', fakeWebp(MAX_SCREENSHOT_BYTES + 1)]]],
      [413, [['profile', new Blob([new Uint8Array(MAX_SAVE_BYTES + 1)])]]],
      // Tiny when zipped, past ten times the cap when unzipped.
      [413, [['run', gzipped(new Uint8Array(MAX_SAVE_UNZIPPED_BYTES + 1))]]],
      [
        400,
        [
          ['screenshot', webp()],
          ['screenshot', webp()],
        ],
      ],
      [400, [['recording', RUN()]]],
      [400, [], { screenshot: 'not a file' }],
    ];
    for (const [status, files, fields] of cases) {
      const w = world();
      const response = await w.sendFiles(files, fields);
      expect(response.status).toBe(status);
      if (status === 413) expect((await response.json()).error).toBe('attachment_too_large');
      expect(w.calls).toEqual([]);
      expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(0);
    }
  });

  test('a save of exactly ten times the cap unzipped is accepted', async () => {
    const w = world();
    const json = `"${'a'.repeat(MAX_SAVE_UNZIPPED_BYTES - 2)}"`;
    expect((await w.sendFiles([['profile', gzipped(json)]])).status).toBe(201);
  });

  test('a performance report: category label, performance.json.gz on the branch, and the screenshot and saves it lacks are listed as not sent', async () => {
    const w = world();
    const response = await w.sendFiles([['performance', PERFORMANCE()]], {
      category: 'performance',
    });
    expect(response.status).toBe(201);
    expect(w.issue().labels).toEqual(['from-game', 'release', 'v1.2.3', 'performance']);
    const tree = JSON.parse(String(w.calls.find((c) => c.url.endsWith('/git/trees'))!.init.body));
    expect(tree.tree).toHaveLength(1);
    expect(tree.tree[0].path).toBe(`${FOLDER}performance.json.gz`);
    const { body } = w.edit()!;
    expect(body).toContain('/performance.json.gz)');
    expect(body).toContain('Not sent: screenshot, profile, run.');
  });

  test('a performance report sent from a run (screenshot, save, run and recording, with a category) is accepted and none is listed as not sent', async () => {
    const w = world();
    const response = await w.sendFiles(
      [
        ['screenshot', webp()],
        ['profile', PROFILE()],
        ['run', RUN()],
        ['performance', PERFORMANCE()],
      ],
      { category: 'performance' },
    );
    expect(response.status).toBe(201);
    const tree = JSON.parse(String(w.calls.find((c) => c.url.endsWith('/git/trees'))!.init.body));
    expect(tree.tree).toHaveLength(4);
    expect(w.edit()!.body).not.toContain('Not sent');
  });

  test('the whole-request cap has room for the screenshot, two saves and the recording at their caps', () => {
    expect(MAX_FEEDBACK_REQUEST_BYTES).toBeGreaterThanOrEqual(
      MAX_SCREENSHOT_BYTES + 2 * MAX_SAVE_BYTES + MAX_PERFORMANCE_BYTES + 2000 + 64 * 1024,
    );
  });

  test('a performance file is optional, and an ordinary report never lists it as not sent', async () => {
    const w = world();
    expect((await w.sendFiles([['run', RUN()]])).status).toBe(201);
    expect(w.edit()!.body).toContain('Not sent: screenshot, profile.');
  });

  test('a performance file is capped at 250 KB zipped and 2.5 MB unzipped, by its bytes', async () => {
    for (const blob of [
      new Blob([new Uint8Array(MAX_PERFORMANCE_BYTES + 1)]),
      gzipped(new Uint8Array(MAX_PERFORMANCE_UNZIPPED_BYTES + 1)),
    ]) {
      const w = world();
      const response = await w.sendFiles([['performance', blob]]);
      expect(response.status).toBe(413);
      expect(await response.json()).toEqual({
        error: 'attachment_too_large',
        field: 'performance',
      });
      expect(w.calls).toEqual([]);
    }
    const w = world();
    // A valid recording padded to exactly the unzipped cap is still taken.
    const room = MAX_PERFORMANCE_UNZIPPED_BYTES - JSON.stringify(performanceReport('x')).length;
    const json = JSON.stringify(performanceReport('x'.repeat(room + 1)));
    expect(json.length).toBe(MAX_PERFORMANCE_UNZIPPED_BYTES);
    expect((await w.sendFiles([['performance', gzipped(json)]])).status).toBe(201);
    const bad = world();
    expect((await bad.sendFiles([['performance', gzipped('not json')]])).status).toBe(400);
    expect(bad.calls).toEqual([]);
  });

  test('a performance file that is JSON but not a recording is 400 and calls nothing', async () => {
    const report = performanceReport();
    const wrong: unknown[] = [
      {},
      [],
      'text',
      null,
      { slot: 1, tanks: ['a'] },
      { ...report, format: 'other' },
      { ...report, version: 2 },
      { ...report, durationMs: 'long' },
      { ...report, device: 'phone' },
      { ...report, summary: null },
      { ...report, frameTimesMs: 'many' },
      { ...report, frameTimesMs: [16, 'x'] },
      { ...report, samples: [1] },
    ];
    for (const json of wrong) {
      const w = world();
      const response = await w.sendFiles([['performance', gzipped(JSON.stringify(json))]]);
      expect(response.status).toBe(400);
      expect(w.calls).toEqual([]);
    }
  });

  test('a missing branch is created with the report as its first commit', async () => {
    const w = world({ git: { missing: true } });
    expect((await w.sendFiles([['run', RUN()]])).status).toBe(201);
    expect(w.git()).toEqual([
      'POST blobs',
      'GET ref/heads/attachments',
      'POST trees',
      'POST commits',
      'POST refs',
    ]);
    const tree = JSON.parse(String(w.calls.find((c) => c.url.endsWith('/git/trees'))!.init.body));
    expect(tree.base_tree).toBeUndefined();
    const commit = JSON.parse(
      String(w.calls.find((c) => c.url.endsWith('/git/commits'))!.init.body),
    );
    expect(commit.parents).toEqual([]);
    const ref = JSON.parse(String(w.calls.find((c) => c.url.endsWith('/git/refs'))!.init.body));
    expect(ref.ref).toBe('refs/heads/attachments');
  });

  test('a ref conflict is retried from the new head, without uploading the blobs again', async () => {
    const w = world({ git: { conflicts: 1 } });
    expect((await w.sendFiles([['run', RUN()]])).status).toBe(201);
    const git = w.git();
    expect(git.filter((call) => call === 'POST blobs')).toHaveLength(1);
    expect(git.filter((call) => call === 'GET ref/heads/attachments')).toHaveLength(2);
    expect(git.filter((call) => call.startsWith('PATCH'))).toHaveLength(2);
    expect(w.edit()!.body).not.toContain('could not be stored');
  });

  test('a write to the branch is tried at most 3 times (decision 123)', async () => {
    expect(MAX_REF_ATTEMPTS).toBe(3);
    const w = world({ git: { conflicts: 10 } });
    expect((await w.sendFiles([['run', RUN()]])).status).toBe(201);
    expect(w.git().filter((call) => call.startsWith('PATCH'))).toHaveLength(3);
  });

  test('when the files cannot be stored, the report is still sent, the issue says so, and the hit stays (decision 121)', async () => {
    for (const git of [{ conflicts: MAX_REF_ATTEMPTS }, { refuse: true }, { throw: true }]) {
      const w = world({ git });
      const response = await w.sendFiles([
        ['screenshot', webp()],
        ['profile', PROFILE()],
      ]);
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ issue: 42 });
      // Changed on purpose: the note is in the edit of the issue made before the upload.
      expect(w.order()[0]).toBe('POST issues');
      expect(w.order().at(-1)).toBe('PATCH issues/42');
      const { body } = w.edit()!;
      expect(body).toContain('The files could not be stored: screenshot.webp, profile.json.gz.');
      expect(body).not.toContain('![Screenshot]');
      expect(body).not.toContain('/blob/attachments/');
      expect(body).not.toContain('Files sent');
      expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(1);
    }
  });

  test('when the edit after the upload fails, the report is still sent and its first text stays', async () => {
    for (const edit of ['refuse', 'throw'] as const) {
      const w = world({ edit });
      const response = await w.sendFiles([['run', RUN()]]);
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ issue: 42 });
      expect(w.git()).toContain('PATCH refs/heads/attachments');
      expect(w.order().at(-1)).toBe('PATCH issues/42');
      expect(w.issue().body).toContain('Files sent: run.json.gz.');
      expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(1);
    }
  });

  test('a refused issue writes no file and gives the hit back; a 5xx, lost or unreadable answer keeps it and writes nothing', async () => {
    // Changed on purpose: the files were committed before the issue; now nothing is written when
    // the issue is refused, so the refund never follows a write. Changed again (third review of
    // #409): a 500 or a gateway's 502 keeps the hit, as GitHub may have made the issue.
    const refused = world({ github: 'refuse' });
    expect((await refused.sendFiles([['run', RUN()]])).status).toBe(502);
    expect(refused.order()).toEqual(['POST issues']);
    expect(refused.connection.db.select().from(feedbackHits).all()).toHaveLength(0);
    for (const github of ['timeout', 'throw', 'truncated', 'error', 'gateway'] as const) {
      const lost = world({ github });
      expect((await lost.sendFiles([['run', RUN()]])).status).toBe(502);
      expect(lost.order()).toEqual(['POST issues']);
      expect(lost.connection.db.select().from(feedbackHits).all()).toHaveLength(1);
    }
  });

  test('no step after the issue gives the hit back', async () => {
    for (const options of [
      {},
      { git: { refuse: true } },
      { git: { throw: true } },
      { edit: 'refuse' as const },
    ]) {
      const w = world(options);
      expect((await w.sendFiles([['run', RUN()]])).status).toBe(201);
      expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(1);
    }
  });

  test('a report without files (level 1) makes no Git call, no edit and no attachments part', async () => {
    const w = world();
    const response = await w.send();
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ issue: 42 });
    expect(w.git()).toEqual([]);
    expect(w.github()).toHaveLength(1);
    expect(w.edit()).toBeNull();
    expect(w.issue().body).not.toContain('Attachments');
  });

  test('Turnstile and the rate limit still come before any upload', async () => {
    const bot = world({ turnstile: false });
    expect((await bot.sendFiles([['run', RUN()]])).status).toBe(403);
    expect(bot.git()).toEqual([]);
    const busy = world();
    for (let i = 0; i < FEEDBACK_PER_ADDRESS_PER_HOUR; i++)
      expect((await busy.send()).status).toBe(201);
    expect((await busy.sendFiles([['run', RUN()]])).status).toBe(429);
    expect(busy.git()).toEqual([]);
  });

  test('the attachments part is small and changes no label', () => {
    const plain = feedbackIssue('hi', {}, GAME);
    const names = ['screenshot.webp', 'profile.json.gz', 'run.json.gz'];
    for (const attachments of [
      { names, state: 'pending' as const },
      { names, state: 'failed' as const },
      {
        names,
        state: 'stored' as const,
        folder: `attachments/${Number.MAX_SAFE_INTEGER}`,
        repository: SECRETS.repository,
      },
    ]) {
      const issue = feedbackIssue('hi', {}, GAME, null, SERVER_VERSION, attachments);
      // Bounded: every name and path is the route's own.
      expect(issue.body.length - plain.body.length).toBeLessThan(1000);
      expect(issue.labels).toEqual(plain.labels);
    }
  });
});

describe('the logs', () => {
  test('the request line holds no message, no address and no secret', async () => {
    const lines: string[] = [];
    cleanups.push(
      setMonitoringForTests({
        sink: { out: (line) => lines.push(line), err: (line) => lines.push(line) },
        reporter: { report: () => {} },
      }),
    );
    const w = world();
    await w.send({ message: 'a secret message' }, {}, '203.0.113.77');
    await w.send({ message: 'zzz-second-note' }, {}, '203.0.113.77');
    await w.send({ message: 'zzz-third-note' }, {}, '203.0.113.77');
    const all = lines.join('\n');
    expect(all).toContain('/api/feedback');
    for (const forbidden of [
      'secret message',
      'zzz-second-note',
      'zzz-third-note',
      '203.0.113.77',
      ...Object.values(SECRETS),
    ])
      expect(all).not.toContain(forbidden);
  });
});
