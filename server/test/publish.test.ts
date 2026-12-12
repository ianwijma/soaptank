import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { tanks, tankVersions, users } from '../src/schema';
import { startSession } from '../src/sessions';
import { setSetting } from '../src/settings';
import { NOW, TEST_AUTH, addTank, addUser, throwawayDatabase } from './helpers';

const GAME = TEST_AUTH.gameOrigin;
const DAY = 24 * 60 * 60 * 1000;

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

const part = (type: number, x = 0, scale = 10000) => ({
  type,
  x,
  y: 0,
  rotation: 0,
  scale,
  twin: -1,
});
/** A good tank: enemy and player, one bubble and a cannon. */
const code = (enemy = true, player = true, bubbleScale = 10000) =>
  encodeBuildCode({
    enemy,
    player,
    parts: [part(1003, 0, bubbleScale), part(2001, 500)],
  });

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const clock = { now: NOW };
  const app = createApp(connection, { now: () => clock.now, auth: TEST_AUTH });
  const login = (values: Parameters<typeof addUser>[1] = {}) => {
    const userId = addUser(connection, values);
    const { id } = startSession(connection, userId, true, NOW);
    return { userId, cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` };
  };
  const post = (
    path: string,
    as: { cookie: string } | null,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    app.request(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: GAME,
        ...(as ? { Cookie: as.cookie } : {}),
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const publish = (as: { cookie: string } | null, body: unknown) => post('/me/tanks', as, body);
  const addVersion = (as: { cookie: string } | null, id: string, body: unknown) =>
    post(`/me/tanks/${id}/versions`, as, body);
  const tankRows = () => connection.db.select().from(tanks).all();
  const versionRows = () => connection.db.select().from(tankVersions).all();
  return { connection, clock, app, login, publish, addVersion, post, tankRows, versionRows };
}

type Json = Record<string, unknown>;
const json = async (response: Response) => (await response.json()) as Json;

describe('publishing a new tank', () => {
  test('a first publish makes the tank, version 1, and the handle; the public reads show it', async () => {
    const { login, publish, app, connection, tankRows, versionRows } = world();
    const ann = login();
    const response = await publish(ann, {
      name: 'Pops',
      code: code(),
      changeNote: 'First',
      handle: 'Ann the Brave',
    });
    expect(response.status).toBe(201);
    const made = await json(response);
    expect(made).toMatchObject({
      name: 'Pops',
      version: 1,
      publishedAt: NOW,
      publisher: { handle: 'Ann the Brave' },
      publishesLeftToday: 9,
    });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');

    const [tank] = tankRows();
    expect(tank).toMatchObject({
      id: made.id,
      ownerId: ann.userId,
      name: 'Pops',
      latestVersion: 1,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const [version] = versionRows();
    expect(version).toMatchObject({
      tankId: made.id,
      version: 1,
      code: code(),
      usableAsEnemy: true,
      usableByPlayer: true,
      changeNote: 'First',
      publishedAt: NOW,
    });
    expect(connection.db.select().from(users).where(eq(users.id, ann.userId)).get()?.handle).toBe(
      'Ann the Brave',
    );

    const read = await app.request(`/tanks/${made.id}`);
    expect(read.status).toBe(200);
    expect(await json(read)).toMatchObject({
      name: 'Pops',
      publisher: { handle: 'Ann the Brave' },
      version: { version: 1, changeNote: 'First' },
    });
  });

  test('the tier and the stats come from the code alone, the roles from its marks', async () => {
    const { login, publish, versionRows } = world();
    const ann = login();
    await publish(ann, { name: 'Enemy only', code: code(true, false), handle: 'ann' });
    await publish(ann, { name: 'Player only', code: code(false, true) });
    const [enemy, player] = versionRows();
    expect([enemy!.usableAsEnemy, enemy!.usableByPlayer]).toEqual([true, false]);
    expect([player!.usableAsEnemy, player!.usableByPlayer]).toEqual([false, true]);
    expect(Object.keys(JSON.parse(enemy!.stats))).toEqual(['enemy']);
    expect(Object.keys(JSON.parse(player!.stats))).toEqual(['player']);
    expect(enemy!.tier).toBeGreaterThanOrEqual(1);
  });

  test('a tank with no role marked is refused (decision 120), and a refusal stores nothing', async () => {
    const { login, publish, tankRows, connection } = world();
    const ann = login();
    const response = await publish(ann, {
      name: 'Nobody',
      code: code(false, false),
      handle: 'ann',
    });
    expect(response.status).toBe(400);
    expect(await json(response)).toMatchObject({ error: 'bad_tank', field: 'code' });
    expect(tankRows()).toEqual([]);
    // The handle was not taken either: the whole request is refused.
    expect(connection.db.select().from(users).where(eq(users.id, ann.userId)).get()?.handle).toBe(
      null,
    );
  });

  test('a code that is not a tank, or is not text, is refused whole', async () => {
    const { login, publish, tankRows } = world();
    const ann = login();
    for (const bad of ['', 'garbage', code().slice(0, -3), 5, null, undefined, ['x']]) {
      const response = await publish(ann, { name: 'Bad', code: bad, handle: 'ann' });
      expect(response.status, String(bad)).toBe(400);
      expect(await json(response)).toMatchObject({ error: 'bad_tank' });
    }
    expect(tankRows()).toEqual([]);
  });

  test('the name is up to 24 characters; a name that hits the filter is refused on the spot', async () => {
    const { login, publish, tankRows } = world();
    const ann = login();
    expect((await publish(ann, { name: 'x'.repeat(25), code: code(), handle: 'ann' })).status).toBe(
      400,
    );
    const refused = await publish(ann, { name: 'shit', code: code(), handle: 'ann' });
    expect(refused.status).toBe(400);
    expect(await json(refused)).toMatchObject({ error: 'name_refused', field: 'name' });
    expect((await publish(ann, { code: code(), handle: 'ann' })).status).toBe(400);
    expect(tankRows()).toEqual([]);
    expect((await publish(ann, { name: 'x'.repeat(24), code: code(), handle: 'ann' })).status).toBe(
      201,
    );
  });

  test('the change note is up to 140 characters and optional', async () => {
    const { login, publish, versionRows } = world();
    const ann = login();
    const long = await publish(ann, {
      name: 'A',
      code: code(),
      handle: 'ann',
      changeNote: 'x'.repeat(141),
    });
    expect(await json(long)).toMatchObject({ error: 'change_note_too_long', field: 'changeNote' });
    expect(
      (
        await publish(ann, {
          name: 'A',
          code: code(),
          changeNote: 'x'.repeat(140),
          handle: 'ann',
        })
      ).status,
    ).toBe(201);
    expect((await publish(ann, { name: 'B', code: code(), changeNote: '' })).status).toBe(201);
    expect(versionRows().map((v) => v.changeNote)).toEqual(['x'.repeat(140), null]);
  });

  test('a field the route does not know is refused: no owner, tier, role or stats from the sender', async () => {
    const { login, publish, tankRows } = world();
    const ann = login();
    for (const extra of [{ tier: 6 }, { ownerId: 'x' }, { role: 'owner' }, { stats: {} }]) {
      const response = await publish(ann, { name: 'A', code: code(), handle: 'ann', ...extra });
      expect(response.status).toBe(400);
      expect(await json(response)).toMatchObject({ error: 'unknown_field' });
    }
    expect((await publish(ann, [])).status).toBe(400);
    expect((await publish(ann, 'not json')).status).toBe(400);
    expect(tankRows()).toEqual([]);
  });
});

describe('the terms version (decision 95)', () => {
  test('is stored on the new version row, for a new tank and for a new version', async () => {
    const { login, publish, addVersion, versionRows } = world();
    const ann = login();
    const first = await json(
      await publish(ann, { name: 'Pops', code: code(), handle: 'ann', termsVersion: '1' }),
    );
    const second = await addVersion(ann, first.id as string, {
      code: code(),
      termsVersion: '2.0-b',
    });
    expect(second.status).toBe(201);
    expect(versionRows().map((row) => [row.version, row.termsVersion])).toEqual([
      [1, '1'],
      [2, '2.0-b'],
    ]);
  });

  test('absent is stored as null (an older game)', async () => {
    const { login, publish, addVersion, versionRows } = world();
    const ann = login();
    const first = await json(await publish(ann, { name: 'Pops', code: code(), handle: 'ann' }));
    await addVersion(ann, first.id as string, { code: code() });
    expect(versionRows().map((row) => row.termsVersion)).toEqual([null, null]);
  });

  test('a bad value is 400 and stores nothing', async () => {
    const { login, publish, addVersion, tankRows, versionRows } = world();
    const ann = login();
    const bad = ['', 'x'.repeat(33), 'one two', 'v1/2', 1, null, ['1']];
    for (const termsVersion of bad) {
      const response = await publish(ann, {
        name: 'A',
        code: code(),
        handle: 'ann',
        termsVersion,
      });
      expect(response.status).toBe(400);
      expect(await json(response)).toMatchObject({
        error: 'bad_terms_version',
        field: 'termsVersion',
      });
    }
    expect(tankRows()).toEqual([]);
    const first = await json(await publish(ann, { name: 'Pops', code: code(), handle: 'ann' }));
    const response = await addVersion(ann, first.id as string, { code: code(), termsVersion: '!' });
    expect(response.status).toBe(400);
    expect(versionRows()).toHaveLength(1);
  });

  test('is not in the public reads', async () => {
    const { login, publish, app } = world();
    const ann = login();
    const made = await json(
      await publish(ann, { name: 'Pops', code: code(), handle: 'ann', termsVersion: '1' }),
    );
    const read = await app.request(`/tanks/${made.id}`);
    expect(JSON.stringify(await json(read))).not.toMatch(/terms/i);
  });
});

describe('the handle (decision 121)', () => {
  test('the first publish needs one; it may hold spaces and be 32 characters', async () => {
    const { login, publish } = world();
    const ann = login();
    const missing = await publish(ann, { name: 'A', code: code() });
    expect(missing.status).toBe(400);
    expect(await json(missing)).toMatchObject({ error: 'handle_required', field: 'handle' });
    expect(
      (await publish(ann, { name: 'A', code: code(), handle: 'a b '.repeat(8).trim() })).status,
    ).toBe(201);
  });

  test('a handle is refused when too long, odd, or on the filter; nothing is stored', async () => {
    const { login, publish, tankRows } = world();
    const ann = login();
    for (const [handle, error] of [
      ['x'.repeat(33), 'handle_too_long'],
      ['', 'handle_empty'],
      ['a  b', 'handle_characters'],
      ['<script>', 'handle_characters'],
      ['Moderator', 'handle_refused'],
      ['Deleted user', 'handle_refused'],
    ] as const) {
      const response = await publish(ann, { name: 'A', code: code(), handle });
      expect(response.status, handle).toBe(400);
      expect(await json(response), handle).toMatchObject({ error, field: 'handle' });
    }
    expect(tankRows()).toEqual([]);
  });

  test('a handle must be unique, whatever the case; the second account may pick another', async () => {
    const { login, publish, tankRows } = world();
    const ann = login();
    const bob = login();
    expect((await publish(ann, { name: 'A', code: code(), handle: 'Ann' })).status).toBe(201);
    const taken = await publish(bob, { name: 'B', code: code(), handle: 'ANN' });
    expect(taken.status).toBe(409);
    expect(await json(taken)).toMatchObject({ error: 'handle_taken', field: 'handle' });
    expect(tankRows()).toHaveLength(1);
    expect((await publish(bob, { name: 'B', code: code(), handle: 'Bob' })).status).toBe(201);
  });

  test('a handle that was released by a deleted account is free to take', async () => {
    const { login, publish, connection } = world();
    const gone = addUser(connection, { handle: 'Ann' });
    connection.sqlite.run(
      "update users set deleted_at = 5, discord_id = null, kept_discord_id = 'd', handle = null where id = ?",
      [gone],
    );
    const bob = login();
    expect((await publish(bob, { name: 'B', code: code(), handle: 'Ann' })).status).toBe(201);
  });

  test('an account that has a handle cannot send one again', async () => {
    const { login, publish } = world();
    const ann = login({ handle: 'Ann' });
    const response = await publish(ann, { name: 'A', code: code(), handle: 'Other' });
    expect(response.status).toBe(400);
    expect(await json(response)).toMatchObject({ error: 'handle_already_set' });
    expect((await publish(ann, { name: 'A', code: code() })).status).toBe(201);
  });
});

describe('who may publish', () => {
  test('nobody without a login, or from another site, or without JSON', async () => {
    const { login, publish, post, tankRows } = world();
    const ann = login();
    const body = { name: 'A', code: code(), handle: 'ann' };
    expect((await publish(null, body)).status).toBe(401);
    expect((await post('/me/tanks', ann, body, { Origin: 'https://evil.example' })).status).toBe(
      403,
    );
    expect((await post('/me/tanks', ann, body, { 'Content-Type': 'text/plain' })).status).toBe(415);
    expect(tankRows()).toEqual([]);
  });

  test('a banned account may not publish, pick a handle or add a version', async () => {
    const { login, publish, addVersion, connection, tankRows } = world();
    const ann = login({ bannedAt: NOW - 1, handle: 'Ann' });
    const own = addTank(connection, ann.userId);
    for (const response of [
      await publish(ann, { name: 'A', code: code() }),
      await addVersion(ann, own, { code: code() }),
    ]) {
      expect(response.status).toBe(403);
      expect(await json(response)).toEqual({ error: 'banned' });
    }
    expect(tankRows()).toHaveLength(1);
  });

  test('a moderator and the owner publish like a player', async () => {
    const { login, publish } = world();
    const moderator = login({ role: 'moderator' });
    const owner = login({ discordId: TEST_AUTH.ownerDiscordId });
    expect(
      (await publish(moderator, { name: 'M', code: code(), handle: 'Mod person' })).status,
    ).toBe(201);
    expect((await publish(owner, { name: 'O', code: code(), handle: 'The boss' })).status).toBe(
      201,
    );
  });

  test('a body over the limit is refused with 413 before it is read', async () => {
    const { login, post, tankRows } = world();
    const ann = login();
    const huge = JSON.stringify({ name: 'A', code: 'x'.repeat(300_000), handle: 'ann' });
    const response = await post('/me/tanks', ann, huge);
    expect(response.status).toBe(413);
    expect(tankRows()).toEqual([]);
  });
});

describe('a new version', () => {
  test('is version 2 of the same tank; the first version and the name stay as they were', async () => {
    const { login, publish, addVersion, versionRows, tankRows, clock } = world();
    const ann = login();
    const first = await json(await publish(ann, { name: 'Pops', code: code(), handle: 'ann' }));
    const before = versionRows()[0]!;
    clock.now = NOW + 1000;
    const response = await addVersion(ann, first.id as string, {
      code: code(true, false),
      changeNote: 'Enemy only now',
    });
    expect(response.status).toBe(201);
    expect(await json(response)).toMatchObject({
      id: first.id,
      name: 'Pops',
      version: 2,
      publishedAt: NOW + 1000,
    });
    expect(versionRows()).toHaveLength(2);
    expect(versionRows().find((v) => v.version === 1)).toEqual(before);
    expect(versionRows().find((v) => v.version === 2)).toMatchObject({
      code: code(true, false),
      usableByPlayer: false,
      changeNote: 'Enemy only now',
    });
    expect(tankRows()[0]).toMatchObject({
      name: 'Pops',
      latestVersion: 2,
      createdAt: NOW,
      updatedAt: NOW + 1000,
    });
  });

  test('moves the tank to the tier of its latest version', async () => {
    const { login, publish, addVersion, app, tankRows, versionRows } = world();
    const ann = login();
    const first = await json(await publish(ann, { name: 'Pops', code: code(), handle: 'ann' }));
    const small = versionRows()[0]!.tier;
    await addVersion(ann, first.id as string, { code: code(true, true, 30000) });
    const big = versionRows().find((v) => v.version === 2)!.tier;
    expect(big).toBeGreaterThan(small);
    expect(tankRows()[0]!.latestVersion).toBe(2);
    const inSmall = await json(await app.request(`/tanks?tier=${small}`));
    const inBig = await json(await app.request(`/tanks?tier=${big}`));
    expect(inSmall.total).toBe(0);
    expect(inBig.total).toBe(1);
  });

  test('takes no name: the published name is permanent (decision 109)', async () => {
    const { login, publish, addVersion, tankRows } = world();
    const ann = login();
    const first = await json(await publish(ann, { name: 'Pops', code: code(), handle: 'ann' }));
    const response = await addVersion(ann, first.id as string, { code: code(), name: 'Renamed' });
    expect(response.status).toBe(400);
    expect(await json(response)).toMatchObject({ error: 'unknown_field' });
    expect(tankRows()[0]!.name).toBe('Pops');
  });

  test('only the publisher can add one; a missing, an odd and a removed tank are told apart', async () => {
    const { login, publish, addVersion, connection, versionRows } = world();
    const ann = login();
    const bob = login({ handle: 'Bob' });
    const first = await json(await publish(ann, { name: 'Pops', code: code(), handle: 'ann' }));
    const id = first.id as string;
    const notYours = await addVersion(bob, id, { code: code() });
    expect(notYours.status).toBe(403);
    expect(await json(notYours)).toMatchObject({ error: 'forbidden' });
    expect((await addVersion(ann, 'nothing', { code: code() })).status).toBe(404);
    expect((await addVersion(ann, 'a b', { code: code() })).status).toBe(404);
    expect((await addVersion(null, id, { code: code() })).status).toBe(401);
    connection.sqlite.run('update tanks set removed_at = 5, removed_by = ? where id = ?', [
      ann.userId,
      id,
    ]);
    // To anyone but the owner a removed tank is not there at all.
    expect((await addVersion(bob, id, { code: code() })).status).toBe(404);
    const removed = await addVersion(ann, id, { code: code() });
    expect(removed.status).toBe(403);
    expect(await json(removed)).toMatchObject({ error: 'removed' });
    expect(versionRows()).toHaveLength(1);
  });

  test('a bad code or a long note is refused whole', async () => {
    const { login, publish, addVersion, versionRows } = world();
    const ann = login();
    const first = await json(await publish(ann, { name: 'Pops', code: code(), handle: 'ann' }));
    const id = first.id as string;
    expect((await addVersion(ann, id, { code: 'nope' })).status).toBe(400);
    expect((await addVersion(ann, id, { code: code(false, false) })).status).toBe(400);
    expect((await addVersion(ann, id, { code: code(), changeNote: 'x'.repeat(141) })).status).toBe(
      400,
    );
    expect(versionRows()).toHaveLength(1);
  });
});

describe('the daily cap (decision 125)', () => {
  test('is 10 a day for tanks and versions together; the 11th is a 429 with Retry-After', async () => {
    const { login, publish, addVersion, tankRows, versionRows, clock } = world();
    const ann = login();
    clock.now = NOW + 6 * 3_600_000; // 06:00 UTC
    const first = await json(await publish(ann, { name: 'T0', code: code(), handle: 'ann' }));
    expect(first.publishesLeftToday).toBe(9);
    for (let i = 1; i < 5; i++)
      expect((await publish(ann, { name: `T${i}`, code: code() })).status).toBe(201);
    for (let i = 0; i < 5; i++)
      expect((await addVersion(ann, first.id as string, { code: code() })).status).toBe(201);
    const refused = await publish(ann, { name: 'Late', code: code() });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe(String(18 * 3600));
    expect(await json(refused)).toMatchObject({ error: 'daily_cap', retryAfterSeconds: 18 * 3600 });
    const refusedVersion = await addVersion(ann, first.id as string, { code: code() });
    expect(refusedVersion.status).toBe(429);
    expect(tankRows()).toHaveLength(5);
    expect(versionRows()).toHaveLength(10);
  });

  test('a refusal does not use up the cap, and another account has its own', async () => {
    const { login, publish, tankRows } = world();
    const ann = login();
    const bob = login();
    for (let i = 0; i < 12; i++)
      await publish(ann, { name: 'x'.repeat(25), code: code(), handle: 'ann' });
    for (let i = 0; i < 10; i++)
      expect(
        (await publish(ann, { name: `T${i}`, code: code(), handle: i === 0 ? 'ann' : undefined }))
          .status,
      ).toBe(201);
    expect((await publish(ann, { name: 'T10', code: code() })).status).toBe(429);
    expect((await publish(bob, { name: 'B', code: code(), handle: 'bob' })).status).toBe(201);
    expect(tankRows()).toHaveLength(11);
  });

  test('starts again at midnight UTC, and counts the day, not the last 24 hours', async () => {
    const { login, publish, clock } = world();
    const ann = login();
    clock.now = NOW + DAY - 1000; // one second before midnight
    for (let i = 0; i < 10; i++)
      await publish(ann, { name: `T${i}`, code: code(), handle: i === 0 ? 'ann' : undefined });
    const refused = await publish(ann, { name: 'Late', code: code() });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('1');
    clock.now = NOW + DAY;
    expect((await publish(ann, { name: 'Next day', code: code() })).status).toBe(201);
  });

  test('follows the setting: the owner changes it and the next publish sees it', async () => {
    const { login, publish, connection } = world();
    const ann = login();
    setSetting(connection, 'publishes-per-day', 2, ann.userId, NOW);
    expect((await publish(ann, { name: 'A', code: code(), handle: 'ann' })).status).toBe(201);
    expect((await publish(ann, { name: 'B', code: code() })).status).toBe(201);
    expect((await publish(ann, { name: 'C', code: code() })).status).toBe(429);
    setSetting(connection, 'publishes-per-day', 3, ann.userId, NOW);
    expect((await publish(ann, { name: 'C', code: code() })).status).toBe(201);
  });
});
