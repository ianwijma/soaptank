import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { MAX_EXISTS_IDS } from '../src/routes/exists';
import { tanks } from '../src/schema';
import { NOW, TEST_AUTH, addTank, addUser, throwawayDatabase } from './helpers';

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const app = createApp(connection, { now: () => NOW, auth: TEST_AUTH });
  const owner = addUser(connection, { handle: 'ann' });
  const get = async (path: string) => {
    const response = await app.request(path);
    return { response, body: (await response.json()) as any };
  };
  return { connection, owner, get };
}

describe('GET /exists?tanks=<ids>', () => {
  test('answers which of the tanks are there, once each, in the order asked', async () => {
    const { connection, owner, get } = world();
    const a = addTank(connection, owner);
    const b = addTank(connection, owner);
    const { response, body } = await get(`/exists?tanks=${b},unknown,${a},${b}`);
    expect(response.status).toBe(200);
    expect(body).toEqual({ exist: [b, a] });
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=60');
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
  });

  test('a removed tank is left out, the same as one that never was; restoring brings it back', async () => {
    const { connection, owner, get } = world();
    const kept = addTank(connection, owner);
    const removed = addTank(connection, owner);
    connection.db
      .update(tanks)
      .set({ removedAt: NOW, removedBy: owner })
      .where(eq(tanks.id, removed))
      .run();
    expect((await get(`/exists?tanks=${kept},${removed}`)).body).toEqual({ exist: [kept] });
    connection.db
      .update(tanks)
      .set({ removedAt: null, removedBy: null })
      .where(eq(tanks.id, removed))
      .run();
    expect((await get(`/exists?tanks=${kept},${removed}`)).body).toEqual({
      exist: [kept, removed],
    });
  });

  test('a tank its publisher hid, and a tank of a deleted account, still exist', async () => {
    const { connection, owner, get } = world();
    const hidden = addTank(connection, owner);
    connection.db
      .update(tanks)
      .set({ hiddenFromPublisherPage: true })
      .where(eq(tanks.id, hidden))
      .run();
    const gone = addUser(connection, { deletedAt: NOW });
    const orphan = addTank(connection, gone);
    expect((await get(`/exists?tanks=${hidden},${orphan}`)).body).toEqual({
      exist: [hidden, orphan],
    });
  });

  test('takes up to the most ids and no more', async () => {
    const { connection, owner, get } = world();
    const real = addTank(connection, owner);
    const ids = (n: number) => [real, ...Array.from({ length: n - 1 }, (_, i) => `x${i}`)];
    const ok = await get(`/exists?tanks=${ids(MAX_EXISTS_IDS).join(',')}`);
    expect(ok.response.status).toBe(200);
    expect(ok.body).toEqual({ exist: [real] });
    const tooMany = await get(`/exists?tanks=${ids(MAX_EXISTS_IDS + 1).join(',')}`);
    expect(tooMany.response.status).toBe(400);
    expect(tooMany.response.headers.get('cache-control')).toBe('no-store');
  });

  test('refuses a missing list, an empty or odd id, and a part it does not know', async () => {
    const { get } = world();
    for (const path of [
      '/exists',
      '/exists?tanks=',
      '/exists?tanks=a,,b',
      '/exists?tanks=a%20b',
      `/exists?tanks=${'x'.repeat(65)}`,
      '/exists?tanks=a&tanks=b',
      '/exists?tanks=a&page=2',
      '/exists?ids=a',
    ]) {
      const { response, body } = await get(path);
      expect(response.status, path).toBe(400);
      expect(body.error, path).toBe('bad_query');
      expect(response.headers.get('cache-control'), path).toBe('no-store');
    }
  });
});
