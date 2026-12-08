import { afterEach, describe, expect, test } from 'bun:test';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { PRIVATE_PREFIXES } from '../src/routes/private';
import { LIST_CACHE_SECONDS } from '../src/routes/public';
import { PACK_CACHE_SECONDS } from '../src/routes/packs';
import { NOW, TEST_AUTH, addTank, addUser, throwawayDatabase } from './helpers';

/**
 * The cache rules of the whole API in one place (docs/backend-security.md, section 7; decision 9b:
 * Cloudflare keeps anonymous reads). Every GET address the program has must be in exactly one of
 * three groups, so an address added later cannot go to Cloudflare without a decision:
 *
 * - **private**: a login, never cached (`private, no-store`);
 * - **public**: the same for everyone, cached for a set time on a 200 and never on anything else;
 * - **the probe**: `/healthz`, never cached.
 */
const PUBLIC_PREFIXES = ['/tanks', '/packs', '/exists', '/publishers'] as const;
const PROBES = ['/healthz'] as const;

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});
function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const app = createApp(connection, { now: () => NOW, auth: TEST_AUTH });
  const maker = addUser(connection, { handle: 'maker' });
  const tank = addTank(connection, maker, { name: 'Cached' });
  return { app, connection, maker, tank };
}

const firstSegment = (path: string) => `/${path.split('/')[1]}`;

describe('every GET address belongs to one cache group', () => {
  test('the routes of the app are all private, public or the probe', () => {
    const { app } = world();
    const gets = [...new Set(app.routes.filter((r) => r.method === 'GET').map((r) => r.path))];
    expect(gets.length).toBeGreaterThan(5);
    const groups = new Set<string>([...PRIVATE_PREFIXES, ...PUBLIC_PREFIXES, ...PROBES]);
    // A new address with a prefix that is in no group fails here, so it gets a cache rule first.
    expect(gets.filter((path) => !groups.has(firstSegment(path)))).toEqual([]);
    // And each group is really in use (a renamed prefix would leave a stale list above).
    for (const prefix of [...PUBLIC_PREFIXES, ...PROBES])
      expect(gets.some((path) => firstSegment(path) === prefix)).toBe(true);
  });
});

describe('the public reads, asked without a login', () => {
  const cached = (seconds: number) => `public, s-maxage=${seconds}`;

  test.each([
    ['/tanks', LIST_CACHE_SECONDS],
    ['/packs', LIST_CACHE_SECONDS],
  ])('%s: 200 is kept for %i seconds', async (path, seconds) => {
    const { app } = world();
    const response = await app.request(path);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(cached(seconds));
  });

  test('a tank, one version and the maker page are kept for the list time', async () => {
    const { app, tank, maker } = world();
    for (const path of [`/tanks/${tank}`, `/tanks/${tank}/versions/1`, `/publishers/${maker}`]) {
      const response = await app.request(path);
      expect(response.status, path).toBe(200);
      expect(response.headers.get('cache-control'), path).toBe(cached(LIST_CACHE_SECONDS));
    }
  });

  test('a pack of a finished week is kept for a day, longer than a list', () => {
    expect(PACK_CACHE_SECONDS).toBe(86_400);
    expect(PACK_CACHE_SECONDS).toBeGreaterThan(LIST_CACHE_SECONDS);
  });

  test('every public answer is open to any site, with no cookie and no credentials', async () => {
    const { app, tank, maker } = world();
    for (const path of [
      '/tanks',
      '/packs',
      `/tanks/${tank}`,
      `/tanks/${tank}/versions/1`,
      `/publishers/${maker}`,
    ]) {
      const response = await app.request(path, {
        headers: { Origin: 'https://example.com', Cookie: 'soaptank_session=whatever' },
      });
      expect(response.headers.get('access-control-allow-origin'), path).toBe('*');
      expect(response.headers.get('access-control-allow-credentials'), path).toBeNull();
      expect(response.headers.get('set-cookie'), path).toBeNull();
      expect(response.headers.get('x-content-type-options'), path).toBe('nosniff');
    }
  });

  test('a refusal or a missing thing is never cached', async () => {
    const { app } = world();
    for (const path of [
      '/tanks/no-such-tank',
      '/tanks/no-such-tank/versions/1',
      '/publishers/no-such-maker',
      '/packs/not-a-week',
      '/tanks?tier=banana',
    ]) {
      const response = await app.request(path);
      expect(response.status, path).not.toBe(200);
      expect(response.headers.get('cache-control'), path).toBe('no-store');
    }
  });
});

describe('the rest', () => {
  test('the probe is never cached', async () => {
    const { app } = world();
    const response = await app.request('/healthz');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test('an address the program does not have is never cached', async () => {
    const { app } = world();
    const response = await app.request('/nothing-here');
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  test.each(PRIVATE_PREFIXES)(
    '%s answers private, even when nobody is logged in',
    async (prefix) => {
      const { app } = world();
      const response = await app.request(`${prefix}/anything`);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    },
  );
});
