import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { SUBSCRIPTIONS_MAX } from '../src/subscriptions';
import { librarySubscriptions, tanks, tankVersions, users } from '../src/schema';
import { NOW, addTank, addUser } from './helpers';
import { GAME, closeWorldsAfterEach, moderationWorld, type Who } from './moderation-world';

/**
 * The account's subscriptions (decision 185): a reference to a workshop tank, the version held,
 * the version seen and the weekly pack's date. Own only, allowed to a banned account, kept by a soft
 * delete, gone with a full erasure.
 */
closeWorldsAfterEach();

function world() {
  const w = moderationWorld();
  const owner = addUser(w.connection, { handle: 'maker', discordId: 'maker' });
  /** A published tank with `versions` versions. */
  const tank = (versions = 1) => {
    const id = addTank(w.connection, owner);
    for (let version = 2; version <= versions; version++)
      w.connection.db
        .insert(tankVersions)
        .values({
          tankId: id,
          version,
          code: 'ST2.example',
          usableAsEnemy: true,
          usableByPlayer: false,
          publishedAt: NOW,
          tier: 1,
          stats: '{}',
          statsVersion: 1,
        })
        .run();
    w.connection.db.update(tanks).set({ latestVersion: versions }).where(eq(tanks.id, id)).run();
    return id;
  };
  const headers = (as: Who) => ({
    'Content-Type': 'application/json',
    Origin: GAME,
    ...(as ? { Cookie: as.cookie } : {}),
  });
  const put = (as: Who, id: string, body: unknown) =>
    w.app.request(`/me/subscriptions/${id}`, {
      method: 'PUT',
      headers: headers(as),
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const remove = (as: Who, id: string) =>
    w.app.request(`/me/subscriptions/${id}`, { method: 'DELETE', headers: headers(as) });
  const list = async (as: Who) =>
    ((await (await w.get(as, '/me/subscriptions')).json()) as any).subscriptions;
  const held = (userId: string) =>
    w.connection.db
      .select()
      .from(librarySubscriptions)
      .where(eq(librarySubscriptions.userId, userId))
      .all();
  return { ...w, maker: owner, tank, put, remove, list, held };
}

const mine = { version: 1, seenVersion: 1, pack: null };

describe('the account subscriptions', () => {
  test('a player subscribes, lists in the order they subscribed, and unsubscribes', async () => {
    const w = world();
    const ann = w.login({ discordId: '9001', handle: 'Ann' });
    const [a, b] = [w.tank(), w.tank(3)];
    expect(await w.list(ann)).toEqual([]);
    const first = await w.put(ann, a, mine);
    expect(first.status).toBe(201);
    expect(first.headers.get('cache-control')).toBe('private, no-store');
    expect(await first.json()).toEqual({ id: a, ...mine, changedAt: NOW });
    w.clock.now = NOW + 1000;
    expect((await w.put(ann, b, { version: 2, seenVersion: 3, pack: '2026-12-04' })).status).toBe(
      201,
    );
    expect(await w.list(ann)).toEqual([
      { id: a, ...mine, changedAt: NOW },
      { id: b, version: 2, seenVersion: 3, pack: '2026-12-04', changedAt: NOW + 1000 },
    ]);
    expect((await w.remove(ann, a)).status).toBe(200);
    expect((await w.list(ann)).map((s: any) => s.id)).toEqual([b]);
    expect((await w.remove(ann, a)).status).toBe(404);
  });

  test('a put on a tank held replaces it in place: a picked version, a version seen, a pack mark taken off', async () => {
    const w = world();
    const ann = w.login({ discordId: '9002', handle: 'Ann' });
    const id = w.tank(4);
    await w.put(ann, id, { version: 1, seenVersion: 1, pack: '2026-12-04' });
    w.clock.now = NOW + 5000;
    const replaced = await w.put(ann, id, { version: 3, seenVersion: 4, pack: null });
    expect(replaced.status).toBe(200);
    expect(await replaced.json()).toEqual({
      id,
      version: 3,
      seenVersion: 4,
      pack: null,
      changedAt: NOW + 5000,
    });
    // The time of subscribing stays, so the library keeps its order.
    expect(w.held(ann.userId)[0].createdAt).toBe(NOW);
    expect(w.held(ann.userId)).toHaveLength(1);
  });

  test('the same put again changes nothing, not even the time of the change', async () => {
    const w = world();
    const ann = w.login({ discordId: '9003', handle: 'Ann' });
    const id = w.tank(2);
    await w.put(ann, id, { version: 1, seenVersion: 2, pack: null });
    w.clock.now = NOW + 9000;
    const again = await w.put(ann, id, { version: 1, seenVersion: 2, pack: null });
    expect(again.status).toBe(200);
    expect(((await again.json()) as any).changedAt).toBe(NOW);
  });

  test('it is the account in the session: nobody sees or removes another account subscription', async () => {
    const w = world();
    const ann = w.login({ discordId: '9004', handle: 'Ann' });
    const bob = w.login({ discordId: '9005', handle: 'Bob' });
    const id = w.tank();
    await w.put(ann, id, mine);
    expect(await w.list(bob)).toEqual([]);
    expect((await w.remove(bob, id)).status).toBe(404);
    expect(await w.list(ann)).toHaveLength(1);
    // Bob subscribes to the same tank on his own account; Ann's row is not his.
    expect((await w.put(bob, id, { version: 1, seenVersion: 1, pack: '2026-12-04' })).status).toBe(
      201,
    );
    expect((await w.list(ann))[0].pack).toBeNull();
  });

  test('nobody logged in learns nothing and changes nothing', async () => {
    const w = world();
    const id = w.tank();
    expect((await w.get(null, '/me/subscriptions')).status).toBe(401);
    expect((await w.put(null, id, mine)).status).toBe(401);
    expect((await w.remove(null, id)).status).toBe(401);
    expect(w.connection.db.select().from(librarySubscriptions).all()).toEqual([]);
  });

  test('a banned account may keep subscriptions (the matrix: it may own a library)', async () => {
    const w = world();
    const bad = w.login({ discordId: '9006', handle: 'Bad', bannedAt: NOW - 1 });
    expect((await w.put(bad, w.tank(), mine)).status).toBe(201);
    expect(await w.list(bad)).toHaveLength(1);
  });

  test('a tank that is not public, or a version it does not have, is not found: nothing says which', async () => {
    const w = world();
    const ann = w.login({ discordId: '9007', handle: 'Ann' });
    const id = w.tank(2);
    const gone = w.tank();
    w.connection.db
      .update(tanks)
      .set({ removedAt: NOW, removedBy: w.maker })
      .where(eq(tanks.id, gone))
      .run();
    const hidden = w.tank();
    w.connection.db
      .update(tanks)
      .set({ hiddenFromPublisherPage: true })
      .where(eq(tanks.id, hidden))
      .run();
    for (const [tank, body] of [
      ['nosuchtank', mine],
      [gone, mine],
      [id, { version: 3, seenVersion: 3, pack: null }],
      ['bad id!', mine],
    ] as const) {
      const response = await w.put(ann, tank, body);
      expect(response.status, tank).toBe(404);
      // The same answer for every one of them: nothing says which it was.
      expect(await response.json(), tank).toEqual({ error: 'not_found' });
    }
    // A tank its publisher hid is still one to subscribe to (decision 110).
    expect((await w.put(ann, hidden, mine)).status).toBe(201);
    expect(await w.list(ann)).toHaveLength(1);
  });

  test('a tank removed after it was subscribed to cannot be changed, only unsubscribed from', async () => {
    const w = world();
    const ann = w.login({ discordId: '9016', handle: 'Ann' });
    const id = w.tank(2);
    await w.put(ann, id, { version: 1, seenVersion: 1, pack: '2026-12-04' });
    w.connection.db
      .update(tanks)
      .set({ removedAt: NOW, removedBy: w.maker })
      .where(eq(tanks.id, id))
      .run();
    // The game drops a removed tank at start-up (the exists check); until then the row is its own.
    expect((await w.put(ann, id, { version: 1, seenVersion: 1, pack: null })).status).toBe(404);
    expect((await w.remove(ann, id)).status).toBe(200);
    expect(await w.list(ann)).toEqual([]);
  });

  test('the version seen is not below the version held and not above the tank newest', async () => {
    const w = world();
    const ann = w.login({ discordId: '9008', handle: 'Ann' });
    const id = w.tank(2);
    for (const body of [
      { version: 2, seenVersion: 1, pack: null },
      { version: 1, seenVersion: 3, pack: null },
    ]) {
      const response = await w.put(ann, id, body);
      expect(response.status).toBe(400);
      expect(((await response.json()) as any).error).toBe('bad_seen');
    }
    expect(await w.list(ann)).toEqual([]);
  });

  test('every field is checked, an unknown field and a body that is not JSON are refused', async () => {
    const w = world();
    const ann = w.login({ discordId: '9009', handle: 'Ann' });
    const id = w.tank();
    const code = async (body: unknown) =>
      ((await (await w.put(ann, id, body)).json()) as any).error;
    for (const version of [0, -1, 1.5, '1', null, undefined, 1_000_000_000])
      expect(await code({ ...mine, version })).toBe('bad_version');
    for (const seenVersion of [0, 1.5, '1', null, undefined])
      expect(await code({ ...mine, seenVersion })).toBe('bad_seen');
    for (const pack of [
      '',
      'week 1',
      '2026-12-4',
      '2026-12-04 ',
      '2026-99-99',
      '2026-02-30',
      5,
      undefined,
    ])
      expect(await code({ ...mine, pack })).toBe('bad_pack');
    expect(await code({ ...mine, owner: 'other' })).toBe('unknown_field');
    expect(await code({ ...mine, userId: 'other' })).toBe('unknown_field');
    expect(await code('not json')).toBe('bad_json');
    expect(await code([1])).toBe('bad_json');
    expect(await w.list(ann)).toEqual([]);
  });

  test('a body over the small cap is refused with 413, and a change must be JSON from the game', async () => {
    const w = world();
    const ann = w.login({ discordId: '9010', handle: 'Ann' });
    const id = w.tank();
    expect((await w.put(ann, id, { ...mine, pack: 'x'.repeat(5000) })).status).toBe(413);
    const noJson = await w.app.request(`/me/subscriptions/${id}`, {
      method: 'DELETE',
      headers: { Origin: GAME, Cookie: ann.cookie },
    });
    expect(noJson.status).toBe(415);
    const foreign = await w.app.request(`/me/subscriptions/${id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        Cookie: ann.cookie,
      },
      body: JSON.stringify(mine),
    });
    expect(foreign.status).toBe(403);
    expect(await w.list(ann)).toEqual([]);
  });

  test('an account holds SUBSCRIPTIONS_MAX subscriptions, then says it is full; a held one can still change', async () => {
    const w = world();
    const ann = w.login({ discordId: '9011', handle: 'Ann' });
    const ids = Array.from({ length: SUBSCRIPTIONS_MAX }, () => w.tank(2));
    for (const [i, id] of ids.entries())
      w.connection.db
        .insert(librarySubscriptions)
        .values({
          userId: ann.userId,
          tankId: id,
          version: 1,
          seenVersion: 1,
          pack: null,
          createdAt: NOW + i,
          changedAt: NOW + i,
        })
        .run();
    const extra = await w.put(ann, w.tank(), mine);
    expect(extra.status).toBe(409);
    expect(((await extra.json()) as any).error).toBe('subscriptions_full');
    expect((await w.put(ann, ids[0], { version: 2, seenVersion: 2, pack: null })).status).toBe(200);
    // Another account has room of its own.
    const bob = w.login({ discordId: '9012', handle: 'Bob' });
    expect((await w.put(bob, ids[0], mine)).status).toBe(201);
  });

  test('a soft delete keeps the subscriptions; a full erasure deletes them and nobody else', async () => {
    const w = world();
    const boss = w.owner();
    const ann = w.login({ discordId: '9013', handle: 'Ann' });
    const bob = w.login({ discordId: '9014', handle: 'Bob' });
    const id = w.tank();
    await w.put(ann, id, { version: 1, seenVersion: 1, pack: '2026-12-04' });
    await w.put(bob, id, mine);
    await w.post(ann, '/me/delete-account', {});
    expect(w.held(ann.userId)).toHaveLength(1);
    expect((await w.post(boss, `/moderation/accounts/${ann.userId}/erase`, {})).status).toBe(200);
    expect(w.held(ann.userId)).toEqual([]);
    expect(
      w.connection.db.select().from(users).where(eq(users.id, ann.userId)).get(),
    ).toMatchObject({ erasedAt: NOW });
    expect(await w.list(bob)).toHaveLength(1);
  });

  test("a new subscription to the account's own tank is refused; an old one still updates (decision 178)", async () => {
    const w = world();
    const ann = w.login({ discordId: '9020', handle: 'Ann' });
    const bob = w.login({ discordId: '9021', handle: 'Bob' });
    const own = addTank(w.connection, ann.userId);
    const refused = await w.put(ann, own, mine);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as any).error).toBe('own_tank');
    expect(w.held(ann.userId)).toEqual([]);
    // Another account's tank, and another account subscribing to this one, are fine.
    expect((await w.put(ann, w.tank(), mine)).status).toBe(201);
    expect((await w.put(bob, own, mine)).status).toBe(201);
    // A self-subscription made before the rule is kept in step, and can be removed.
    w.connection.db
      .insert(librarySubscriptions)
      .values({ userId: ann.userId, tankId: own, ...mine, createdAt: NOW, changedAt: NOW })
      .run();
    expect((await w.put(ann, own, { ...mine, pack: '2026-01-02' })).status).toBe(200);
    expect((await w.remove(ann, own)).status).toBe(200);
    expect((await w.put(ann, own, mine)).status).toBe(409);
  });

  test('a tank is never erased, so a subscription row can be neither orphaned nor point at a missing version', () => {
    const w = world();
    const ann = w.login({ discordId: '9015', handle: 'Ann' });
    const id = w.tank();
    const insert = (values: Partial<typeof librarySubscriptions.$inferInsert>) =>
      w.connection.db
        .insert(librarySubscriptions)
        .values({
          userId: ann.userId,
          tankId: id,
          version: 1,
          seenVersion: 1,
          pack: null,
          createdAt: NOW,
          changedAt: NOW,
          ...values,
        })
        .run();
    expect(() => insert({ tankId: 'no-such-tank' })).toThrow();
    expect(() => insert({ version: 7, seenVersion: 7 })).toThrow();
    expect(() => insert({ seenVersion: 0, version: 1 })).toThrow();
    expect(() => insert({ pack: 'Friday' })).toThrow();
    expect(() => insert({ userId: 'no-such-user' })).toThrow();
    expect(() => insert({})).not.toThrow();
    expect(() => insert({})).toThrow();
  });
});
