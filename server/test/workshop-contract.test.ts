import { afterEach, describe, expect, test } from 'bun:test';
import { encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { createWorkshopClient, WorkshopError } from '../../src/game/services/workshop-client';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { newId } from '../src/ids';
import { tanks, tankVersions, useCounts } from '../src/schema';
import { checkTankCode, versionFieldsOf } from '../src/tank-submission';
import { NOW, addUser, throwawayDatabase } from './helpers';

/**
 * The game's workshop client against the real API app (no network, no fake): what the server
 * answers is what the client reads, so the two cannot drift apart without this test failing. The
 * client's own failure cases, against a hand-made fake server, are in `tests/workshop-client.test.ts`.
 */

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const app = createApp(connection, { now: () => NOW });
  // The app's `request` is a fetch: the client talks to it as it would to the network.
  const client = createWorkshopClient({
    baseUrl: 'https://api.example',
    fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
      app.request(String(input), init)) as typeof fetch,
  });
  return { connection, client };
}

function publish(connection: Connection, handle: string | null, enemy: boolean, player: boolean) {
  const code = encodeBuildCode({
    enemy,
    player,
    parts: [part(1003), part(2001, 500)],
  });
  const checked = checkTankCode(code);
  if (!checked.ok) throw new Error(checked.error);
  const fields = versionFieldsOf(checked.tank);
  const owner = addUser(connection, handle === null ? { deletedAt: NOW } : { handle });
  const id = newId();
  connection.db.transaction((tx) => {
    tx.insert(tanks)
      .values({
        id,
        ownerId: owner,
        name: 'Pops',
        latestVersion: 2,
        createdAt: NOW,
        updatedAt: NOW,
      })
      .run();
    tx.insert(tankVersions)
      .values({ tankId: id, version: 1, publishedAt: NOW - 1000, changeNote: null, ...fields })
      .run();
    tx.insert(tankVersions)
      .values({ tankId: id, version: 2, publishedAt: NOW, changeNote: 'More guns', ...fields })
      .run();
  });
  connection.db
    .insert(useCounts)
    .values({
      tankId: id,
      version: 1,
      day: new Date(NOW).toISOString().slice(0, 10),
      kind: 'chosen',
      count: 7,
    })
    .run();
  return { id, code, tier: fields.tier };
}

describe('the client reads what the server answers', () => {
  test('a list of cards', async () => {
    const { connection, client } = world();
    const made = publish(connection, 'ann', true, true);
    const result = await client.list({ tier: made.tier });
    expect(result).toMatchObject({ page: 1, pageSize: 20, total: 1, hasMore: false });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: made.id,
      name: 'Pops',
      publisher: { id: expect.any(String), handle: 'ann' },
      version: 2,
      code: made.code,
      tier: made.tier,
      usableAsEnemy: true,
      usableByPlayer: true,
      uses: { total: 7, recent: 7 },
    });
    expect(typeof result.items[0].fromLevel).toBe('number');
  });

  test('every sort, type and a page, as the client spells them', async () => {
    const { connection, client } = world();
    const made = publish(connection, 'ann', true, false);
    for (const sort of ['newest', 'updated', 'most-used', 'most-used-recent'] as const)
      for (const type of [undefined, 'enemy', 'player', 'both'] as const) {
        const result = await client.list({ tier: made.tier, sort, type, q: 'ANN', page: 1 });
        expect(result.items.length, `${sort} ${type}`).toBe(
          type === 'player' || type === 'both' ? 0 : 1,
        );
      }
    // No tier at all is the "All" list; a publisher id finds the publisher's tanks.
    expect((await client.list({})).items).toHaveLength(1);
    const [card] = (await client.list({})).items;
    expect((await client.list({ publisher: card.publisher.id! })).items).toHaveLength(1);
    expect((await client.list({ tier: made.tier, page: 2 })).items).toEqual([]);
  });

  test('a card of a tank only enemies use has no level; a deleted publisher has no handle', async () => {
    const { connection, client } = world();
    const made = publish(connection, null, true, false);
    const [card] = (await client.list({ tier: made.tier })).items;
    expect(card.fromLevel).toBeNull();
    expect(card.publisher).toEqual({ id: null, handle: null });
  });

  test('a tank, its versions, and one version of it', async () => {
    const { connection, client } = world();
    const made = publish(connection, 'ann', true, true);
    const latest = await client.tank(made.id);
    expect(latest).toMatchObject({
      id: made.id,
      latestVersion: 2,
      uses: { total: 7, recent: 7 },
      version: { version: 2, changeNote: 'More guns', code: made.code, statsVersion: 1 },
    });
    expect(latest.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(latest.version.stats).toHaveProperty('enemy');
    const first = await client.tank(made.id, 1);
    expect(first.version).toMatchObject({ version: 1, changeNote: null });
  });

  test('"no such tank" and a refusal are told apart', async () => {
    const { client } = world();
    const kind = async (promise: Promise<unknown>) =>
      promise.then(
        () => 'none',
        (error: WorkshopError) => error.kind,
      );
    expect(await kind(client.tank('nothing'))).toBe('not-found');
    expect(await kind(client.tank('nothing', 3))).toBe('not-found');
  });
});
