import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { newId } from '../src/ids';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { packEntries, packs, tanks, useCounts, users } from '../src/schema';
import { startSession } from '../src/sessions';
import { NOW, TEST_AUTH, addTank, addUser, throwawayDatabase } from './helpers';

const GAME = TEST_AUTH.gameOrigin;
const TODAY = new Date(NOW).toISOString().slice(0, 10);

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

const code = (enemy = true, player = true) =>
  encodeBuildCode({
    enemy,
    player,
    parts: [
      { type: 1003, x: 0, y: 0, rotation: 0, scale: 10000, twin: -1 },
      { type: 2001, x: 500, y: 0, rotation: 0, scale: 10000, twin: -1 },
    ],
  });

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const app = createApp(connection, { now: () => NOW, auth: TEST_AUTH });
  const login = (values: Parameters<typeof addUser>[1] = {}) => {
    const userId = addUser(connection, values);
    const { id } = startSession(connection, userId, true, NOW);
    return { userId, cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` };
  };
  const call = (
    method: string,
    path: string,
    as: { cookie: string } | null,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Origin: GAME,
        ...(as ? { Cookie: as.cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const get = (path: string) => app.request(path);
  return { connection, app, login, call, get };
}
type Json = Record<string, unknown>;
const json = async (response: Response) => (await response.json()) as Json;

const addUses = (connection: Connection, tankId: string, count: number, version = 1) =>
  connection.db
    .insert(useCounts)
    .values({ tankId, version, day: TODAY, kind: 'chosen', count })
    .run();

describe('GET /publishers/<id> (decisions 108 and 122)', () => {
  test('gives the publisher and the totals: the tanks and their uses, no 30-day figure', async () => {
    const { connection, get, login } = world();
    const ann = login({ handle: 'Ann the Brave' });
    const a = addTank(connection, ann.userId);
    const b = addTank(connection, ann.userId);
    addUses(connection, a, 5);
    addUses(connection, b, 7);
    // Another account's uses are not hers.
    addUses(connection, addTank(connection, addUser(connection, { handle: 'bob' })), 100);
    const response = await get(`/publishers/${ann.userId}`);
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({
      id: ann.userId,
      handle: 'Ann the Brave',
      totals: { tanks: 2, uses: 12 },
    });
  });

  test('is public: open to any site, cacheable, the same with a cookie', async () => {
    const { connection, app, get, login } = world();
    const ann = login({ handle: 'ann' });
    addTank(connection, ann.userId);
    const response = await app.request(`/publishers/${ann.userId}`, {
      headers: { Origin: 'https://anywhere.example', Cookie: ann.cookie },
    });
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=60');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.text()).toBe(await (await get(`/publishers/${ann.userId}`)).text());
  });

  test('the name in the address is ignored; any other part of the address is refused', async () => {
    const { connection, get, login } = world();
    const ann = login({ handle: 'ann' });
    addTank(connection, ann.userId);
    const named = await get(`/publishers/${ann.userId}?name=Somebody%20else`);
    expect(named.status).toBe(200);
    expect(await json(named)).toMatchObject({ handle: 'ann' });
    for (const query of ['?tier=1', '?name=a&name=b', '?page=2'])
      expect((await get(`/publishers/${ann.userId}${query}`)).status, query).toBe(400);
  });

  test('a hidden tank and a removed tank are in neither total', async () => {
    const { connection, get, login } = world();
    const ann = login({ handle: 'ann' });
    const shown = addTank(connection, ann.userId);
    const hidden = addTank(connection, ann.userId);
    const removed = addTank(connection, ann.userId);
    for (const id of [shown, hidden, removed]) addUses(connection, id, 10);
    connection.db
      .update(tanks)
      .set({ hiddenFromPublisherPage: true })
      .where(eq(tanks.id, hidden))
      .run();
    connection.db
      .update(tanks)
      .set({ removedAt: NOW, removedBy: ann.userId })
      .where(eq(tanks.id, removed))
      .run();
    expect((await json(await get(`/publishers/${ann.userId}`))).totals).toEqual({
      tanks: 1,
      uses: 10,
    });
  });

  test('a changed handle is what the page says (the cache aside), a deleted account has no page, and the id never changes', async () => {
    const { connection, get, login } = world();
    const ann = login({ handle: 'ann' });
    addTank(connection, ann.userId);
    connection.db.update(users).set({ handle: 'Anna' }).where(eq(users.id, ann.userId)).run();
    expect(await json(await get(`/publishers/${ann.userId}`))).toMatchObject({
      id: ann.userId,
      handle: 'Anna',
    });
    const gone = addUser(connection, { deletedAt: NOW });
    addTank(connection, gone);
    // A deleted account has no page: the lists give its tanks no publisher id either.
    expect((await get(`/publishers/${gone}`)).status).toBe(404);
  });

  test('an account with no tank, an unknown id and an odd id are all 404', async () => {
    const { get, login } = world();
    const nobody = login({ handle: 'nobody' });
    for (const id of [nobody.userId, 'unknown', 'a%20b', 'x'.repeat(65)]) {
      const response = await get(`/publishers/${id}`);
      expect(response.status, id).toBe(404);
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  });
});

describe('PATCH /me/tanks/<id>: hide and show (decision 110)', () => {
  test('hiding takes the tank out of every list and keeps it by its link; showing brings it back', async () => {
    const { connection, call, get, login } = world();
    const ann = login({ handle: 'ann' });
    const id = addTank(connection, ann.userId);
    expect((await get('/tanks?tier=1')).status).toBe(200);
    expect((await json(await get('/tanks'))).total).toBe(1);

    const hide = await call('PATCH', `/me/tanks/${id}`, ann, { hidden: true });
    expect(hide.status).toBe(200);
    expect(await json(hide)).toEqual({ id, hidden: true });
    expect(hide.headers.get('cache-control')).toBe('private, no-store');
    expect((await json(await get('/tanks'))).total).toBe(0);
    expect((await json(await get(`/tanks?publisher=${ann.userId}`))).total).toBe(0);
    expect((await json(await get('/tanks?tier=1&q=ann'))).total).toBe(0);
    expect((await get(`/tanks/${id}`)).status).toBe(200);
    expect((await get(`/tanks/${id}/versions/1`)).status).toBe(200);

    expect((await call('PATCH', `/me/tanks/${id}`, ann, { hidden: false })).status).toBe(200);
    expect((await json(await get('/tanks'))).total).toBe(1);
  });

  test('takes no other field: a published name is permanent (decision 109)', async () => {
    const { connection, call, login } = world();
    const ann = login({ handle: 'ann' });
    const id = addTank(connection, ann.userId, { name: 'Pops' });
    for (const body of [
      { hidden: true, name: 'Renamed' },
      { name: 'Renamed' },
      { hidden: 'yes' },
      {},
      [],
    ]) {
      const response = await call('PATCH', `/me/tanks/${id}`, ann, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    const row = connection.db.select().from(tanks).where(eq(tanks.id, id)).get()!;
    expect(row).toMatchObject({ name: 'Pops', hiddenFromPublisherPage: false });
  });

  test('only the publisher: another account, no login, a banned account, a removed tank, a missing tank', async () => {
    const { connection, call, login } = world();
    const ann = login({ handle: 'ann' });
    const bob = login({ handle: 'bob' });
    const banned = login({ handle: 'eve', bannedAt: NOW - 1 });
    const id = addTank(connection, ann.userId);
    const evesTank = addTank(connection, banned.userId);
    const patch = (as: { cookie: string } | null, tank: string) =>
      call('PATCH', `/me/tanks/${tank}`, as, { hidden: true });
    expect((await patch(bob, id)).status).toBe(403);
    expect((await patch(null, id)).status).toBe(401);
    expect(await json(await patch(banned, evesTank))).toEqual({ error: 'banned' });
    expect((await patch(ann, 'nothing')).status).toBe(404);
    expect((await patch(ann, 'a b')).status).toBe(404);
    connection.db
      .update(tanks)
      .set({ removedAt: NOW, removedBy: ann.userId })
      .where(eq(tanks.id, id))
      .run();
    // To anyone but the owner a removed tank is not there at all.
    expect((await patch(bob, id)).status).toBe(404);
    const removed = await patch(ann, id);
    expect(removed.status).toBe(403);
    expect(await json(removed)).toEqual({ error: 'removed' });
    expect(
      connection.db
        .select()
        .from(tanks)
        .all()
        .filter((t) => t.hiddenFromPublisherPage),
    ).toEqual([]);
  });

  test('another site cannot do it, nor a request that is not JSON', async () => {
    const { connection, call, login } = world();
    const ann = login({ handle: 'ann' });
    const id = addTank(connection, ann.userId);
    expect(
      (
        await call(
          'PATCH',
          `/me/tanks/${id}`,
          ann,
          { hidden: true },
          { Origin: 'https://evil.example' },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await call(
          'PATCH',
          `/me/tanks/${id}`,
          ann,
          { hidden: true },
          { 'Content-Type': 'text/plain' },
        )
      ).status,
    ).toBe(415);
  });
});

describe('GET /me/tanks', () => {
  test('lists the account’s own tanks, hidden and removed ones too, and no one else’s', async () => {
    const { connection, call, login } = world();
    const ann = login({ handle: 'ann' });
    const bob = login({ handle: 'bob' });
    const one = addTank(connection, ann.userId, { name: 'One', tier: 1 });
    const two = addTank(connection, ann.userId, { name: 'Two', tier: 2 });
    addTank(connection, bob.userId, { name: 'Bobs' });
    connection.db
      .update(tanks)
      .set({ hiddenFromPublisherPage: true })
      .where(eq(tanks.id, two))
      .run();
    const response = await call('GET', '/me/tanks', ann);
    expect(response.status).toBe(200);
    const { tanks: own } = (await json(response)) as {
      tanks: { id: string; name: string; hidden: boolean; removed: boolean; tier: number }[];
    };
    expect(own.map((t) => t.id).sort()).toEqual([one, two].sort());
    expect(own.find((t) => t.id === two)).toMatchObject({
      name: 'Two',
      hidden: true,
      removed: false,
      tier: 2,
    });
    expect((await call('GET', '/me/tanks', null)).status).toBe(401);
  });

  test('a banned account may still read its list', async () => {
    const { connection, call, login } = world();
    const eve = login({ handle: 'eve', bannedAt: NOW - 1 });
    addTank(connection, eve.userId);
    expect((await call('GET', '/me/tanks', eve)).status).toBe(200);
  });
});

describe('PUT /me/handle (decision 121)', () => {
  test('changes the handle freely, with spaces, up to 32 characters', async () => {
    const { connection, call, login, get } = world();
    const ann = login({ handle: 'ann' });
    addTank(connection, ann.userId);
    const response = await call('PUT', '/me/handle', ann, { handle: 'Ann the Brave' });
    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({ handle: 'Ann the Brave' });
    expect((await json(await get(`/publishers/${ann.userId}`))).handle).toBe('Ann the Brave');
    expect((await call('PUT', '/me/handle', ann, { handle: 'x'.repeat(32) })).status).toBe(200);
    expect((await call('PUT', '/me/handle', ann, { handle: 'x'.repeat(33) })).status).toBe(400);
  });

  test('a handle in use is refused, whatever the case; the account’s own handle in another case is a change', async () => {
    const { call, login } = world();
    const ann = login({ handle: 'Ann' });
    login({ handle: 'Bob' });
    const taken = await call('PUT', '/me/handle', ann, { handle: 'BOB' });
    expect(taken.status).toBe(409);
    expect(await json(taken)).toMatchObject({ error: 'handle_taken' });
    expect((await call('PUT', '/me/handle', ann, { handle: 'ANN' })).status).toBe(200);
    expect((await call('PUT', '/me/handle', ann, { handle: 'ANN' })).status).toBe(200);
  });

  test('the old handle is free for anybody the moment it is left', async () => {
    const { call, login } = world();
    const ann = login({ handle: 'Ann' });
    const bob = login({ handle: 'Bob' });
    await call('PUT', '/me/handle', ann, { handle: 'Anna' });
    expect((await call('PUT', '/me/handle', bob, { handle: 'Ann' })).status).toBe(200);
  });

  test('the text rules and the name filter hold, and a field the route does not know is refused', async () => {
    const { call, login } = world();
    const ann = login({ handle: 'ann' });
    for (const [body, error] of [
      [{ handle: '' }, 'handle_empty'],
      [{ handle: 'a  b' }, 'handle_characters'],
      [{ handle: 'Moderator' }, 'handle_refused'],
      [{ handle: 7 }, 'handle_not_text'],
      [{ handle: 'ok', role: 'owner' }, 'unknown_field'],
      [{}, 'handle_not_text'],
    ] as const) {
      const response = await call('PUT', '/me/handle', ann, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await json(response)).toMatchObject({ error });
    }
  });

  test('not for a banned account, not without a login, not from another site', async () => {
    const { call, login, connection } = world();
    const eve = login({ handle: 'eve', bannedAt: NOW - 1 });
    const ann = login({ handle: 'ann' });
    expect(await json(await call('PUT', '/me/handle', eve, { handle: 'free' }))).toEqual({
      error: 'banned',
    });
    expect((await call('PUT', '/me/handle', null, { handle: 'free' })).status).toBe(401);
    expect(
      (await call('PUT', '/me/handle', ann, { handle: 'free' }, { Origin: 'https://evil.example' }))
        .status,
    ).toBe(403);
    expect(connection.db.select().from(users).where(eq(users.id, eve.userId)).get()?.handle).toBe(
      'eve',
    );
  });

  test('a pack keeps the handle it was built with; only a blank credit is filled (decision 81)', async () => {
    const { connection, call, login } = world();
    const ann = login({ handle: 'Ann' });
    const tank = addTank(connection, ann.userId);
    const packId = newId();
    connection.db
      .insert(packs)
      .values({ id: packId, kind: 'weekly-top', week: '2026-12-04', perTier: 10, builtAt: NOW })
      .run();
    const entry = (rank: number, tankId: string, handle: string | null) =>
      connection.db
        .insert(packEntries)
        .values({
          packId,
          tier: 1,
          rank,
          tankId,
          version: 1,
          name: 'T',
          publisherHandle: handle,
          code: 'ST2.example',
        })
        .run();
    const blank = addTank(connection, ann.userId);
    entry(1, tank, 'Ann');
    entry(2, blank, null);
    expect((await call('PUT', '/me/handle', ann, { handle: 'Anna' })).status).toBe(200);
    const rows = connection.db.select().from(packEntries).all();
    expect(rows.find((r) => r.rank === 1)!.publisherHandle).toBe('Ann');
    expect(rows.find((r) => r.rank === 2)!.publisherHandle).toBe('Anna');
  });
});

describe('the code is not asked for here', () => {
  test('a tank published through the API is listed under its publisher by id', async () => {
    const { call, get, login } = world();
    const ann = login();
    const made = await json(
      await call('POST', '/me/tanks', ann, { name: 'Pops', code: code(), handle: 'Ann' }),
    );
    const list = await json(await get(`/tanks?publisher=${ann.userId}`));
    expect(list.total).toBe(1);
    expect((list.items as Json[])[0]).toMatchObject({
      id: made.id,
      publisher: { id: ann.userId, handle: 'Ann' },
    });
    expect(await json(await get(`/publishers/${ann.userId}`))).toMatchObject({
      totals: { tanks: 1, uses: 0 },
    });
  });
});
