import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import { readConfig, type FeedbackConfig } from '../src/config';
import { setMonitoringForTests } from '../src/monitoring';
import {
  FEEDBACK_PER_DAY,
  hashAddress,
  sanitiseMessage,
  FEEDBACK_REPOSITORY,
} from '../src/routes/feedback';
import { feedbackHits } from '../src/schema';
import { NOW, TEST_AUTH, throwawayDatabase } from './helpers';

const AUTH = { ...TEST_AUTH, behindCloudflare: true };
const GAME = AUTH.gameOrigin;
const SECRETS: FeedbackConfig = {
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
    turnstile?: boolean;
    github?: 'ok' | 'refuse' | 'throw';
  } = {},
) {
  const connection = throwawayDatabase();
  cleanups.push(() => connection.close());
  let now = NOW;
  const calls: Call[] = [];
  const feedbackFetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('challenges.cloudflare.com'))
      return Response.json({ success: options.turnstile ?? true });
    if (options.github === 'throw') throw new Error('network down');
    if (options.github === 'refuse')
      return Response.json({ message: 'Bad credentials' }, { status: 401 });
    return Response.json({ number: 42 }, { status: 201 });
  };
  const app = createApp(connection, {
    now: () => now,
    auth: options.login === false ? null : AUTH,
    feedback: options.feedback === undefined ? SECRETS : options.feedback,
    feedbackFetch,
  });
  const send = (
    fields: Record<string, string> = {},
    headers: Record<string, string> = {},
    ip = '203.0.113.7',
  ) => {
    const form = new FormData();
    const all: Record<string, string> = {
      message: 'The pause button is hidden.',
      details: JSON.stringify({ build: { version: '1.2.3' } }),
      turnstileToken: 'token-ok',
      ...fields,
    };
    for (const [name, value] of Object.entries(all)) form.set(name, value);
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
    issue: () => JSON.parse(String(calls.find((c) => c.url.includes('api.github.com'))!.init.body)),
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

  test('the configuration holds the secrets only when all three are set, and never fails', () => {
    const all = {
      SOAPTANK_FEEDBACK_GITHUB_TOKEN: 'a',
      SOAPTANK_TURNSTILE_SECRET: 'b',
      SOAPTANK_FEEDBACK_HASH_SECRET: 'c',
    };
    expect(readConfig({ NODE_ENV: 'development', ...all }).feedback).toEqual({
      githubToken: 'a',
      turnstileSecret: 'b',
      hashSecret: 'c',
    });
    for (const missing of Object.keys(all)) {
      const env: Record<string, string> = { NODE_ENV: 'development', ...all };
      delete env[missing];
      expect(readConfig(env).feedback).toBeUndefined();
    }
    expect(readConfig({ NODE_ENV: 'development' }).feedback).toBeUndefined();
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

  test('without a login the game origin works, and the address header is trusted', async () => {
    const w = world({ login: false });
    expect((await w.send()).status).toBe(201);
    expect((await w.send()).status).toBe(201);
    expect((await w.send()).status).toBe(429);
    expect((await w.send({}, {}, '198.51.100.9')).status).toBe(201);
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
            ? Response.json({ success: true })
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

  test('it is asked before the rate limit counts anything', async () => {
    const w = world({ turnstile: false });
    for (let i = 0; i < 5; i++) expect((await w.send()).status).toBe(403);
  });
});

describe('the rate limit (decisions 21 and 86)', () => {
  test('the third report from one address in an hour is 429', async () => {
    const w = world();
    expect((await w.send()).status).toBe(201);
    expect((await w.send()).status).toBe(201);
    const third = await w.send();
    expect(third.status).toBe(429);
    expect(w.github()).toHaveLength(2);
    // Another address is not held back by it.
    expect((await w.send({}, {}, '198.51.100.1')).status).toBe(201);
  });

  test('after the hour the same address may report again', async () => {
    const w = world();
    await w.send();
    await w.send();
    expect((await w.send()).status).toBe(429);
    w.advance(HOUR + 1);
    expect((await w.send()).status).toBe(201);
  });

  test('the 21st report of a day is 429, whoever sends it', async () => {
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

  test('a report that GitHub refuses still counts (the hit is stored before the issue)', async () => {
    const w = world({ github: 'refuse' });
    expect((await w.send()).status).toBe(502);
    expect(w.connection.db.select().from(feedbackHits).all()).toHaveLength(1);
  });
});

describe('the issue', () => {
  test('a report becomes an issue in the feedback repository and answers its number', async () => {
    const w = world();
    const response = await w.send();
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ issue: 42 });
    const call = w.github()[0]!;
    expect(call.url).toBe(`https://api.github.com/repos/${FEEDBACK_REPOSITORY}/issues`);
    expect((call.init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${SECRETS.githubToken}`,
    );
    const issue = w.issue();
    expect(issue.title).toBe('From the game: The pause button is hidden.');
    expect(issue.labels).toEqual(['from-game']);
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
    expect(body.startsWith('> first\n>\n> # heading\n> - item\n\n')).toBe(true);
    expect(title).toBe('From the game: first');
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

  test('a preview is labelled and linked, from the details', async () => {
    const w = world();
    await w.send({ details: JSON.stringify({ build: { previewPr: 123 } }) });
    const issue = w.issue();
    expect(issue.labels).toEqual(['from-game', 'preview']);
    expect(issue.body).toContain('https://github.com/ianwijma/soaptank/pull/123');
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
    expect(issue.labels).toEqual(['from-game', 'preview']);
    expect(issue.body).toContain('https://github.com/ianwijma/soaptank/pull/77');
  });

  test('a previewPr that is not a positive whole number is ignored', async () => {
    const w = world();
    await w.send({ details: JSON.stringify({ build: { previewPr: -3 } }) });
    expect(w.issue().labels).toEqual(['from-game']);
    await w.send({ details: JSON.stringify({ build: { previewPr: 1.5 } }) }, {}, '198.51.100.2');
    expect(JSON.parse(String(w.github()[1]!.init.body)).labels).toEqual(['from-game']);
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
