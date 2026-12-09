import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { MAX_EXISTS_IDS } from '../src/routes/exists';
import { tankVersions, tanks } from '../src/schema';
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
  return { connection, owner, get, app };
}

describe('GET /exists?tanks=<ids>', () => {
  test('answers which of the tanks are there, once each, in the order asked', async () => {
    const { connection, owner, get } = world();
    const a = addTank(connection, owner);
    const b = addTank(connection, owner);
    const { response, body } = await get(`/exists?tanks=${b},unknown,${a},${b}`);
    expect(response.status).toBe(200);
    expect(body).toEqual({
      exist: [b, a],
      latest: { [b]: 1, [a]: 1 },
      publisher: { [b]: owner, [a]: owner },
    });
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
    expect((await get(`/exists?tanks=${kept},${removed}`)).body).toEqual({
      exist: [kept],
      latest: { [kept]: 1 },
      publisher: { [kept]: owner },
    });
    connection.db
      .update(tanks)
      .set({ removedAt: null, removedBy: null })
      .where(eq(tanks.id, removed))
      .run();
    expect((await get(`/exists?tanks=${kept},${removed}`)).body).toEqual({
      exist: [kept, removed],
      latest: { [kept]: 1, [removed]: 1 },
      publisher: { [kept]: owner, [removed]: owner },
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
    // The tank of a deleted account has no publisher page, so it names no publisher (decision 73),
    // as its own page says; the hidden tank names its publisher.
    expect((await get(`/exists?tanks=${hidden},${orphan}`)).body).toEqual({
      exist: [hidden, orphan],
      latest: { [hidden]: 1, [orphan]: 1 },
      publisher: { [hidden]: owner },
    });
    expect((await get(`/tanks/${orphan}`)).body.publisher).toEqual({ id: null, handle: null });
  });

  test("names each tank's publisher as its own page does, the same for everyone", async () => {
    const { connection, owner, get, app } = world();
    const other = addUser(connection, { handle: 'bo' });
    const mine = addTank(connection, owner);
    const theirs = addTank(connection, other);
    const { body, response } = await get(`/exists?tanks=${mine},${theirs},unknown`);
    expect(body.publisher).toEqual({ [mine]: owner, [theirs]: other });
    // The same for everyone: an asker who is logged in as the publisher gets the same answer.
    const asOwner = await app.request(`/exists?tanks=${mine},${theirs},unknown`, {
      headers: { cookie: 'session=anything', authorization: 'Bearer anything' },
    });
    expect(await asOwner.json()).toEqual(body);
    expect((await get(`/tanks/${mine}`)).body.publisher.id).toBe(owner);
    expect((await get(`/tanks/${theirs}`)).body.publisher.id).toBe(other);
    // Nothing about the asker, and a public answer like the rest.
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=60');
    expect(Object.keys(body).sort()).toEqual(['exist', 'latest', 'publisher']);
  });

  test('gives the newest version of each tank, as its own page does, after a new version is out', async () => {
    const { connection, owner, get } = world();
    const grown = addTank(connection, owner);
    const same = addTank(connection, owner);
    // A second and a third version of `grown`, published later (the version rows stay as they are).
    for (const version of [2, 3]) {
      connection.db
        .insert(tankVersions)
        .values({
          tankId: grown,
          version,
          code: 'ST2.example',
          usableAsEnemy: true,
          usableByPlayer: false,
          publishedAt: NOW + version,
          tier: 1,
          stats: '{}',
          statsVersion: 1,
        })
        .run();
    }
    connection.db.update(tanks).set({ latestVersion: 3 }).where(eq(tanks.id, grown)).run();
    const { body } = await get(`/exists?tanks=${grown},${same}`);
    expect(body).toEqual({
      exist: [grown, same],
      latest: { [grown]: 3, [same]: 1 },
      publisher: { [grown]: owner, [same]: owner },
    });
    // The tank's own page says the same number.
    expect((await get(`/tanks/${grown}`)).body.latestVersion).toBe(3);
  });

  test('a removed tank and an unknown id have no newest version, and a hidden tank keeps its own', async () => {
    const { connection, owner, get } = world();
    const kept = addTank(connection, owner);
    const hidden = addTank(connection, owner);
    const removed = addTank(connection, owner);
    connection.db
      .update(tanks)
      .set({ hiddenFromPublisherPage: true })
      .where(eq(tanks.id, hidden))
      .run();
    connection.db
      .update(tanks)
      .set({ removedAt: NOW, removedBy: owner })
      .where(eq(tanks.id, removed))
      .run();
    const { body } = await get(`/exists?tanks=${kept},${hidden},${removed},unknown`);
    expect(body).toEqual({
      exist: [kept, hidden],
      latest: { [kept]: 1, [hidden]: 1 },
      publisher: { [kept]: owner, [hidden]: owner },
    });
  });

  test('takes up to the most ids and no more', async () => {
    const { connection, owner, get } = world();
    const real = addTank(connection, owner);
    const ids = (n: number) => [real, ...Array.from({ length: n - 1 }, (_, i) => `x${i}`)];
    const ok = await get(`/exists?tanks=${ids(MAX_EXISTS_IDS).join(',')}`);
    expect(ok.response.status).toBe(200);
    expect(ok.body).toEqual({ exist: [real], latest: { [real]: 1 }, publisher: { [real]: owner } });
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
