import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import type { AuthConfig } from '../src/config';
import type { Connection } from '../src/db';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { startSession } from '../src/sessions';
import { NOW, TEST_AUTH, addUser, throwawayDatabase } from './helpers';

const GAME = TEST_AUTH.gameOrigin;

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});
/** An app with the guard on, and a few routes of its own behind each private prefix. */
function guarded(auth: AuthConfig | null = TEST_AUTH) {
  const connection = throwawayDatabase();
  open.push(connection);
  const app = createApp(connection, { now: () => NOW, auth });
  // The routes under `/me/` need a login of their own; every request here carries one, so these
  // tests are about the guard and nothing else (the session is tested in `sessions.test.ts`).
  const { id } = startSession(connection, addUser(connection), false, NOW);
  const send = app.request.bind(app) as (
    input: string,
    init?: RequestInit,
  ) => Response | Promise<Response>;
  app.request = ((input: string, init: RequestInit = {}) =>
    send(input, {
      ...init,
      headers: { Cookie: `${SESSION_COOKIE_FULL_NAME}=${id}`, ...(init.headers as object) },
    })) as typeof app.request;
  for (const prefix of ['/auth', '/me', '/moderation']) {
    app.get(`${prefix}/thing`, (c) => c.json({ ok: true }));
    app.post(`${prefix}/thing`, (c) => c.json({ changed: true }));
    app.on(['PUT', 'PATCH', 'DELETE'], `${prefix}/thing`, (c) => c.json({ changed: true }));
  }
  app.get('/me', (c) => c.json({ ok: true }));
  // Answers a route builds by hand, without the context's helpers.
  app.get('/me/raw', () => new Response('{}'));
  app.get('/me/redirect', () => Response.redirect('https://soaptank.wijma.cloud/', 302));
  // A method no browser form or script sends without asking first.
  app.on('PURGE', '/me/thing', (c) => c.json({ changed: true }));
  // A route that tries to be cached and to leak: the guard must win.
  app.get('/me/leaky', (c) =>
    c.json({ ok: true }, 200, { 'Cache-Control': 'public, s-maxage=600' }),
  );
  return app;
}
const json = { 'Content-Type': 'application/json' };

describe('every private answer', () => {
  test.each(['/auth/thing', '/me/thing', '/moderation/thing', '/me'])(
    '%s is private, not sniffed, inert and varies by origin',
    async (path) => {
      const response = await guarded().request(path);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('content-security-policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(response.headers.get('vary')).toContain('Origin');
    },
  );

  test('a route cannot make its answer cacheable', async () => {
    const response = await guarded().request('/me/leaky');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  test.each(['/me/raw', '/me/redirect'])(
    'an answer a route built by hand carries every header too (%s)',
    async (path) => {
      const response = await guarded().request(path, { headers: { Origin: GAME } });
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('content-security-policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(response.headers.get('vary')).toContain('Origin');
      expect(response.headers.get('access-control-allow-origin')).toBe(GAME);
      expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    },
  );

  test('the guard is registered before every route, so none added later can miss it', () => {
    const app = guarded();
    const at = (path: string) => app.routes.findIndex((r) => r.path === path);
    for (const prefix of ['/auth', '/me', '/moderation']) {
      expect(at(prefix)).toBeGreaterThanOrEqual(0);
      expect(at(`${prefix}/*`)).toBeGreaterThanOrEqual(0);
    }
    // Everything the app itself mounts after the probe (the public reads) comes after the guard.
    const publicRoute = app.routes.findIndex((r) => r.path.startsWith('/tanks'));
    expect(publicRoute).toBeGreaterThan(at('/me/*'));
  });

  test('errors under a private prefix are private too', async () => {
    const response = await guarded().request('/me/nothing-here');
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  test('the public reads and the probe are not behind the guard', async () => {
    const app = guarded();
    const tanks = await app.request('/tanks?tier=1', {
      headers: { Origin: 'https://example.com' },
    });
    expect(tanks.headers.get('access-control-allow-origin')).toBe('*');
    expect(tanks.headers.get('access-control-allow-credentials')).toBeNull();
    expect((await app.request('/healthz')).status).toBe(200);
  });
});

describe('CORS for the game, with a login', () => {
  test('the game origin is answered with exactly that origin and credentials', async () => {
    const response = await guarded().request('/me/thing', { headers: { Origin: GAME } });
    expect(response.headers.get('access-control-allow-origin')).toBe(GAME);
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
  });

  test.each([
    'https://evil.example',
    'https://soaptank-pr-12.wijma.cloud',
    'https://other.wijma.cloud',
    'https://soaptank.wijma.cloud.evil.example',
    'http://soaptank.wijma.cloud',
    'https://soaptank.wijma.cloud:8443',
    'https://SOAPTANK.wijma.cloud',
    'null',
  ])('another origin (%s) is not allowed and never reflected', async (origin) => {
    const app = guarded();
    const response = await app.request('/me/thing', { headers: { Origin: origin } });
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
    const preflight = await app.request('/me/thing', {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.status).toBe(403);
    expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('a preflight from the game says which methods and headers are allowed, and no more', async () => {
    const response = await guarded().request('/me/thing', {
      method: 'OPTIONS',
      headers: {
        Origin: GAME,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(GAME);
    expect(response.headers.get('access-control-allow-credentials')).toBe('true');
    expect(response.headers.get('access-control-allow-methods')).toBe(
      'GET, POST, PUT, PATCH, DELETE',
    );
    expect(response.headers.get('access-control-allow-headers')).toBe('Content-Type');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  test('a request with no origin (the probe, a command line tool) gets no CORS headers', async () => {
    const response = await guarded().request('/me/thing');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('a request that changes something', () => {
  const changing = ['POST', 'PUT', 'PATCH', 'DELETE'];

  test.each(changing)('%s from the game with a JSON body goes through', async (method) => {
    const response = await guarded().request('/me/thing', {
      method,
      headers: { Origin: GAME, ...json },
      body: '{}',
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ changed: true });
  });

  test.each(changing)('%s with no Origin is refused', async (method) => {
    const response = await guarded().request('/me/thing', { method, headers: json, body: '{}' });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'origin_not_allowed' });
  });

  test.each(changing)('%s from another origin is refused', async (method) => {
    const response = await guarded().request('/me/thing', {
      method,
      headers: { Origin: 'https://soaptank-pr-12.wijma.cloud', ...json },
      body: '{}',
    });
    expect(response.status).toBe(403);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
  });

  test.each([
    ['text/plain'],
    ['application/x-www-form-urlencoded'],
    ['multipart/form-data; boundary=x'],
    ['application/jsonx'],
    ['text/json'],
    [''],
  ])('a body of type %p is refused, even from the game', async (type) => {
    const headers: Record<string, string> = { Origin: GAME };
    if (type !== '') headers['Content-Type'] = type;
    const response = await guarded().request('/me/thing', { method: 'POST', headers, body: '{}' });
    expect(response.status).toBe(415);
    expect(await response.json()).toEqual({ error: 'json_only' });
  });

  test('JSON with a charset and in capitals is still JSON', async () => {
    const response = await guarded().request('/me/thing', {
      method: 'POST',
      headers: { Origin: GAME, 'Content-Type': 'Application/JSON; charset=utf-8' },
      body: '{}',
    });
    expect(response.status).toBe(200);
  });

  test('the checks hold under every private prefix, and for a body-less POST too', async () => {
    const app = guarded();
    for (const prefix of ['/auth', '/me', '/moderation']) {
      const refused = await app.request(`${prefix}/thing`, { method: 'POST' });
      expect(refused.status).toBe(403);
      const ok = await app.request(`${prefix}/thing`, {
        method: 'POST',
        headers: { Origin: GAME, ...json },
      });
      expect(ok.status).toBe(200);
    }
  });

  test('a method that is not a read at all is checked too, known or not', async () => {
    const app = guarded();
    const refused = await app.request('/me/thing', { method: 'PURGE', headers: json });
    expect(refused.status).toBe(403);
    const ok = await app.request('/me/thing', {
      method: 'PURGE',
      headers: { Origin: GAME, ...json },
    });
    expect(ok.status).toBe(200);
  });

  test('a GET changes nothing, so it needs no origin and no type', async () => {
    expect((await guarded().request('/me/thing')).status).toBe(200);
  });
});

describe('without a login configured', () => {
  test.each(['/auth/thing', '/me/thing', '/moderation/thing', '/me'])(
    '%s answers 503 and is still not cacheable',
    async (path) => {
      const response = await guarded(null).request(path);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'login_unavailable' });
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    },
  );

  test('the public reads and the probe go on', async () => {
    const app = guarded(null);
    expect((await app.request('/healthz')).status).toBe(200);
    expect((await app.request('/tanks?tier=1')).status).toBe(200);
  });
});
