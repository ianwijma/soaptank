import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { designPartsFromBuild } from '../../src/game/core/tank-build';
import { AVATARS } from '../../src/game/data/catalog';
import { decodeBuildCode, encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { usableFromLevel } from '../../src/game/simulation/tank-stats';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { newId } from '../src/ids';
import { MAX_PAGE, MAX_SEARCH_LENGTH, PAGE_SIZE, recentFromDay } from '../src/routes/tanks';
import { tanks, tankVersions, useCounts, users } from '../src/schema';
import { checkTankCode, versionFieldsOf } from '../src/tank-submission';
import { NOW, addUser, throwawayDatabase } from './helpers';

const DAY = 86_400_000;
const TODAY = new Date(NOW).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(NOW - n * DAY).toISOString().slice(0, 10);

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});
function setup() {
  const connection = throwawayDatabase();
  open.push(connection);
  const app = createApp(connection, { now: () => NOW });
  const get = async (path: string, headers: Record<string, string> = {}) => {
    const response = await app.request(path, { headers });
    const text = await response.text();
    return { response, text, body: text ? JSON.parse(text) : null };
  };
  return { connection, app, get };
}

interface VersionSeed {
  tier?: number;
  enemy?: boolean;
  player?: boolean;
  code?: string;
  changeNote?: string | null;
  at?: number;
  stats?: string;
}
interface TankSeed {
  id?: string;
  name?: string;
  createdAt?: number;
  updatedAt?: number;
  removed?: string;
  hidden?: boolean;
  versions?: VersionSeed[];
}

/** A tank with its versions, as publishing will store them. Version 1 is the first in the list. */
function seedTank(connection: Connection, ownerId: string, seed: TankSeed = {}) {
  const id = seed.id ?? newId();
  const versions = seed.versions ?? [{}];
  connection.db.transaction((tx) => {
    tx.insert(tanks)
      .values({
        id,
        ownerId,
        name: seed.name ?? 'Test tank',
        latestVersion: versions.length,
        hiddenFromPublisherPage: seed.hidden ?? false,
        removedAt: seed.removed ? NOW : null,
        removedBy: seed.removed ?? null,
        createdAt: seed.createdAt ?? NOW,
        updatedAt: seed.updatedAt ?? seed.createdAt ?? NOW,
      })
      .run();
    versions.forEach((v, i) =>
      tx
        .insert(tankVersions)
        .values({
          tankId: id,
          version: i + 1,
          code: v.code ?? 'ST2.example',
          usableAsEnemy: v.enemy ?? true,
          usableByPlayer: v.player ?? false,
          changeNote: v.changeNote ?? null,
          publishedAt: v.at ?? NOW,
          tier: v.tier ?? 1,
          stats: v.stats ?? '{}',
          statsVersion: 1,
        })
        .run(),
    );
  });
  return id;
}

function addUses(
  connection: Connection,
  tankId: string,
  day: string,
  count: number,
  extra: { version?: number; kind?: 'chosen' | 'pack' } = {},
) {
  connection.db
    .insert(useCounts)
    .values({ tankId, version: extra.version ?? 1, day, kind: extra.kind ?? 'chosen', count })
    .run();
}

const ids = (body: { items: { id: string }[] }) => body.items.map((item) => item.id);

describe('the address of a list', () => {
  const refused = async (path: string, field: string) => {
    const { get } = setup();
    const { response, body } = await get(path);
    expect(response.status).toBe(400);
    expect(body.error).toBe('bad_query');
    expect(body.field).toBe(field);
    expect(response.headers.get('cache-control')).toBe('no-store');
  };

  test('refuses a tier that is not a whole number from 1 to the top tier', async () => {
    await refused('/tanks?tier=0', 'tier');
    await refused('/tanks?tier=9', 'tier');
    await refused('/tanks?tier=2.5', 'tier');
    await refused('/tanks?tier=abc', 'tier');
    await refused('/tanks?tier=', 'tier');
  });
  test('refuses a type that is not player, enemy or both', () =>
    refused('/tanks?tier=1&type=all', 'type'));
  test('refuses a sort it does not know', () => refused('/tanks?tier=1&sort=best', 'sort'));
  test('refuses a page that is not a whole number from 1 to the last', async () => {
    await refused('/tanks?tier=1&page=0', 'page');
    await refused('/tanks?tier=1&page=-1', 'page');
    await refused('/tanks?tier=1&page=1001', 'page');
  });
  test('refuses an empty, blank or very long search', async () => {
    await refused('/tanks?q=', 'q');
    await refused('/tanks?q=%20%20', 'q');
    await refused(`/tanks?q=${'a'.repeat(MAX_SEARCH_LENGTH + 1)}`, 'q');
  });
  test('a search has one spelling: lower case, trimmed, one space (so the cache sees one address)', async () => {
    await refused('/tanks?q=Foam', 'q');
    await refused('/tanks?q=%20foam', 'q');
    await refused('/tanks?q=foam%20', 'q');
    await refused('/tanks?q=foam%20%20fort', 'q');
    const { get } = setup();
    expect((await get('/tanks?q=foam%20fort')).response.status).toBe(200);
  });
  test('refuses a publisher that is not an id', async () => {
    await refused('/tanks?publisher=', 'publisher');
    await refused('/tanks?publisher=a%20b', 'publisher');
    await refused(`/tanks?publisher=${'a'.repeat(65)}`, 'publisher');
  });
  test('has one spelling for a number: no leading zero, no sign', async () => {
    await refused('/tanks?tier=01', 'tier');
    await refused('/tanks?tier=1&page=01', 'page');
    await refused('/tanks?tier=%2B1', 'tier');
  });
  test('refuses a part it does not know and a part given twice', async () => {
    await refused('/tanks?tier=1&x=1', 'x');
    // The author filter of the first browse API is gone: the publisher's id replaces it.
    await refused('/tanks?tier=1&author=ann', 'author');
    await refused('/tanks?tier=1&tier=2', 'tier');
    await refused('/tanks?q=a&q=b', 'q');
  });
});

describe('what a list holds', () => {
  test('only tanks of the tier asked for, by the tier of the latest version', async () => {
    const { connection, get } = setup();
    const owner = addUser(connection, { handle: 'ann' });
    const one = seedTank(connection, owner, { versions: [{ tier: 1 }] });
    const three = seedTank(connection, owner, { versions: [{ tier: 3 }] });
    // A tank whose first version was tier 2 and whose latest is tier 4 is a tier 4 tank.
    const moved = seedTank(connection, owner, { versions: [{ tier: 2 }, { tier: 4 }] });
    expect(ids((await get('/tanks?tier=1')).body)).toEqual([one]);
    expect(ids((await get('/tanks?tier=3')).body)).toEqual([three]);
    expect(ids((await get('/tanks?tier=4')).body)).toEqual([moved]);
    expect(ids((await get('/tanks?tier=2')).body)).toEqual([]);
  });

  test('with no tier every tier is listed (decision 107, "All"), and a tier narrows it', async () => {
    const { connection, get } = setup();
    const owner = addUser(connection, { handle: 'ann' });
    const one = seedTank(connection, owner, { versions: [{ tier: 1 }] });
    const five = seedTank(connection, owner, { versions: [{ tier: 5 }] });
    const all = await get('/tanks');
    expect(all.response.status).toBe(200);
    expect(all.body.total).toBe(2);
    expect([...ids(all.body)].sort()).toEqual([one, five].sort());
    expect(ids((await get('/tanks?tier=5')).body)).toEqual([five]);
  });

  test('the type "both" keeps only tanks marked for both roles', async () => {
    const { connection, get } = setup();
    const owner = addUser(connection, { handle: 'ann' });
    seedTank(connection, owner, { versions: [{ enemy: true, player: false }] });
    seedTank(connection, owner, { versions: [{ enemy: false, player: true }] });
    const both = seedTank(connection, owner, { versions: [{ enemy: true, player: true }] });
    expect(ids((await get('/tanks?type=both')).body)).toEqual([both]);
    expect(ids((await get('/tanks?tier=1&type=both')).body)).toEqual([both]);
    expect(ids((await get('/tanks?tier=2&type=both')).body)).toEqual([]);
  });

  test('one search finds a part of a tank name or of a publisher handle, whatever the case', async () => {
    const { connection, get } = setup();
    const ann = addUser(connection, { handle: 'FoamWright' });
    const bob = addUser(connection, { handle: 'bob' });
    const byName = seedTank(connection, bob, { name: 'Foam Fortress' });
    const byHandle = seedTank(connection, ann, { name: 'Pops' });
    seedTank(connection, bob, { name: 'Drain Dragon' });
    const found = async (q: string) => [...ids((await get(`/tanks?q=${q}`)).body)].sort();
    expect(await found('foam')).toEqual([byName, byHandle].sort());
    expect(await found('fort')).toEqual([byName]);
    expect(await found('wright')).toEqual([byHandle]);
    expect(await found('nothing')).toEqual([]);
    // A space in the text is part of it; the text is not a pattern (no % or _ means anything).
    expect(await found('foam%20f')).toEqual([byName]);
    expect(await found('%25')).toEqual([]);
    expect(await found('_')).toEqual([]);
    // It narrows the other filters instead of replacing them.
    expect(ids((await get('/tanks?q=foam&tier=2')).body)).toEqual([]);
  });

  test('the publisher filter lists the tanks of one publisher id, and not those of a deleted account', async () => {
    const { connection, get } = setup();
    const ann = addUser(connection, { handle: 'Ann' });
    const bob = addUser(connection, { handle: 'bob' });
    const gone = addUser(connection, { deletedAt: NOW });
    const hers = seedTank(connection, ann);
    seedTank(connection, bob);
    seedTank(connection, gone);
    expect(ids((await get(`/tanks?publisher=${ann}`)).body)).toEqual([hers]);
    const nobody = await get('/tanks?publisher=unknown');
    expect(nobody.response.status).toBe(200);
    expect(nobody.body.items).toEqual([]);
    expect((await get(`/tanks?publisher=${gone}`)).body.items).toEqual([]);
  });

  test('the type filter keeps a tank marked for that role, and a tank marked for both is in both', async () => {
    const { connection, get } = setup();
    const owner = addUser(connection, { handle: 'ann' });
    const enemy = seedTank(connection, owner, { versions: [{ enemy: true, player: false }] });
    const player = seedTank(connection, owner, { versions: [{ enemy: false, player: true }] });
    const both = seedTank(connection, owner, { versions: [{ enemy: true, player: true }] });
    const sorted = (list: string[]) => [...list].sort();
    expect(sorted(ids((await get('/tanks?tier=1&type=enemy')).body))).toEqual(
      sorted([enemy, both]),
    );
    expect(sorted(ids((await get('/tanks?tier=1&type=player')).body))).toEqual(
      sorted([player, both]),
    );
    expect(sorted(ids((await get('/tanks?tier=1')).body))).toEqual(sorted([enemy, player, both]));
  });

  test('the marks of the latest version count, not those of an earlier one', async () => {
    const { connection, get } = setup();
    const owner = addUser(connection, { handle: 'ann' });
    const id = seedTank(connection, owner, {
      versions: [
        { enemy: true, player: false },
        { enemy: false, player: true },
      ],
    });
    expect(ids((await get('/tanks?tier=1&type=enemy')).body)).toEqual([]);
    expect(ids((await get('/tanks?tier=1&type=player')).body)).toEqual([id]);
  });

  test('a tank its publisher hid is in no list, no search and not on the publisher page, but its own address shows it (decision 110)', async () => {
    const { connection, get } = setup();
    const ann = addUser(connection, { handle: 'ann' });
    const shown = seedTank(connection, ann, { name: 'Shown' });
    const hidden = seedTank(connection, ann, { name: 'Hidden', hidden: true });
    expect(ids((await get('/tanks?tier=1')).body)).toEqual([shown]);
    expect(ids((await get('/tanks')).body)).toEqual([shown]);
    expect(ids((await get('/tanks?q=hidden')).body)).toEqual([]);
    expect(ids((await get('/tanks?q=ann')).body)).toEqual([shown]);
    expect(ids((await get(`/tanks?publisher=${ann}`)).body)).toEqual([shown]);
    expect((await get('/tanks')).body.total).toBe(1);
    // By its link it is there, with its versions.
    const direct = await get(`/tanks/${hidden}`);
    expect(direct.response.status).toBe(200);
    expect(direct.body.name).toBe('Hidden');
  });

  test('a removed tank is in no list, and restoring it brings it back', async () => {
    const { connection, get } = setup();
    const ann = addUser(connection, { handle: 'ann' });
    const moderator = addUser(connection, { role: 'moderator' });
    const kept = seedTank(connection, ann);
    const gone = seedTank(connection, ann, { removed: moderator });
    expect(ids((await get('/tanks?tier=1')).body)).toEqual([kept]);
    connection.db
      .update(tanks)
      .set({ removedAt: null, removedBy: null })
      .where(eq(tanks.id, gone))
      .run();
    expect((await get('/tanks?tier=1')).body.total).toBe(2);
  });

  test('a card has the tier, the level, the uses and the publisher, and the code to draw it with', async () => {
    const { connection, get } = setup();
    const ann = addUser(connection, { handle: 'ann' });
    const code = encodeBuildCode({
      enemy: true,
      player: true,
      parts: [
        { type: 1003, x: 0, y: 0, rotation: 0, scale: 10000, twin: -1 },
        { type: 2001, x: 500, y: 0, rotation: 0, scale: 10000, twin: -1 },
      ],
    });
    const checked = checkTankCode(code);
    if (!checked.ok) throw new Error(checked.error);
    const fields = versionFieldsOf(checked.tank);
    const id = seedTank(connection, ann, {
      name: 'Pops',
      createdAt: NOW - 3 * DAY,
      updatedAt: NOW - DAY,
      versions: [{ code, tier: fields.tier, enemy: true, player: true }],
    });
    addUses(connection, id, TODAY, 4);
    addUses(connection, id, daysAgo(60), 10);
    const { body } = await get(`/tanks?tier=${fields.tier}`);
    expect(body.items).toEqual([
      {
        id,
        name: 'Pops',
        publisher: { id: ann, handle: 'ann' },
        version: 1,
        code,
        tier: fields.tier,
        fromLevel: usableFromLevel(fields.tier, designPartsFromBuild(decodeBuildCode(code))),
        usableAsEnemy: true,
        usableByPlayer: true,
        uses: { total: 14, recent: 4 },
        createdAt: NOW - 3 * DAY,
        updatedAt: NOW - DAY,
      },
    ]);
    expect(typeof body.items[0].fromLevel).toBe('number');
  });

  test('a tier 7 tank that fits level 6 is usable from level 6, after the first boss', async () => {
    const { connection, get } = setup();
    const ann = addUser(connection, { handle: 'ann' });
    // The Manta's body with one light weapon: tier 7, and the weapon points fit level 6.
    const build = decodeBuildCode(AVATARS.find((tank) => tank.id === 'A10000070')!.sourceCode!);
    let kept = false;
    const code = encodeBuildCode({
      ...build,
      parts: build.parts
        .filter((part) => part.type < 2000 || (part.type === 2023 && !kept && (kept = true)))
        // The one kept weapon is turned into the light one, whatever the Manta carries.
        .map((part) => ({ ...part, type: part.type === 2023 ? 2003 : part.type, twin: -1 })),
    });
    const checked = checkTankCode(code);
    if (!checked.ok) throw new Error(checked.error);
    const fields = versionFieldsOf(checked.tank);
    expect(fields.tier).toBe(7);
    seedTank(connection, ann, {
      name: 'Slim Dread',
      versions: [{ code, tier: fields.tier, enemy: true, player: true }],
    });
    const { body } = await get('/tanks?tier=7');
    expect(body.items[0].fromLevel).toBe(6);
  });

  test('a tank only enemies use has no level, and a code that cannot be read does not break the list', async () => {
    const { connection, get } = setup();
    const ann = addUser(connection, { handle: 'ann' });
    seedTank(connection, ann, { versions: [{ enemy: true, player: false }] });
    seedTank(connection, ann, { versions: [{ enemy: false, player: true, code: 'ST9.nonsense' }] });
    const { response, body } = await get('/tanks?tier=1');
    expect(response.status).toBe(200);
    expect(body.items.map((i: { fromLevel: unknown }) => i.fromLevel)).toEqual([null, null]);
  });

  test('a deleted publisher has no handle and no id, so there is no page to go to', async () => {
    const { connection, get } = setup();
    const gone = addUser(connection, { deletedAt: NOW });
    seedTank(connection, gone);
    const { body } = await get('/tanks?tier=1');
    expect(body.items[0].publisher).toEqual({ id: null, handle: null });
    // And the search for the word "null" does not find them.
    expect((await get('/tanks?q=null')).body.items).toEqual([]);
  });
});

describe('the sorts', () => {
  function crowd() {
    const made = setup();
    const owner = addUser(made.connection, { handle: 'ann' });
    const make = (name: string, createdAt: number, updatedAt: number, versions = 1) =>
      seedTank(made.connection, owner, {
        name,
        createdAt,
        updatedAt,
        versions: Array.from({ length: versions }, () => ({})),
      });
    const a = make('a', NOW - 5 * DAY, NOW - DAY);
    const b = make('b', NOW - 4 * DAY, NOW - 4 * DAY);
    const c = make('c', NOW - 3 * DAY, NOW - 2 * DAY, 2);
    return { ...made, a, b, c };
  }

  test('newest: first published first; latest updated: latest version first', async () => {
    const { get, a, b, c } = crowd();
    expect(ids((await get('/tanks?tier=1&sort=newest')).body)).toEqual([c, b, a]);
    expect(ids((await get('/tanks?tier=1')).body)).toEqual([c, b, a]);
    expect(ids((await get('/tanks?tier=1&sort=updated')).body)).toEqual([a, c, b]);
  });

  test('most used: by all uses, every version and both kinds, and recent by the past 30 days', async () => {
    const { connection, get, a, b, c } = crowd();
    // a: 5 overall, 1 recent. b: 4 overall, 4 recent. c: 6 overall (two versions, two kinds), 0 recent.
    addUses(connection, a, daysAgo(100), 4);
    addUses(connection, a, TODAY, 1);
    addUses(connection, b, daysAgo(2), 4);
    addUses(connection, c, daysAgo(90), 3);
    addUses(connection, c, daysAgo(90), 2, { kind: 'pack' });
    addUses(connection, c, daysAgo(80), 1, { version: 2 });
    expect(ids((await get('/tanks?tier=1&sort=most-used')).body)).toEqual([c, a, b]);
    expect(ids((await get('/tanks?tier=1&sort=most-used-recent')).body)).toEqual([b, a, c]);
    const uses = Object.fromEntries(
      (await get('/tanks?tier=1')).body.items.map((i: { id: string; uses: unknown }) => [
        i.id,
        i.uses,
      ]),
    );
    expect(uses).toEqual({
      [a]: { total: 5, recent: 1 },
      [b]: { total: 4, recent: 4 },
      [c]: { total: 6, recent: 0 },
    });
  });

  test('a count dated after today is not use so far, in the overall figure or the recent one', async () => {
    const { connection, get, a } = crowd();
    addUses(connection, a, daysAgo(-1), 5);
    addUses(connection, a, TODAY, 1);
    const item = (await get('/tanks?tier=1')).body.items.find((i: { id: string }) => i.id === a);
    expect(item.uses.recent).toBe(1);
  });

  test('recent is 30 days, today included: day 29 back counts, day 30 back does not', async () => {
    expect(recentFromDay(NOW)).toBe(daysAgo(29));
    const { connection, get, a } = crowd();
    addUses(connection, a, daysAgo(29), 2);
    addUses(connection, a, daysAgo(30), 7);
    const item = (await get('/tanks?tier=1')).body.items.find((i: { id: string }) => i.id === a);
    expect(item.uses).toEqual({ total: 9, recent: 2 });
  });

  test('equal figures keep one fixed order, newest first', async () => {
    const { get, a, b, c } = crowd();
    expect(ids((await get('/tanks?tier=1&sort=most-used')).body)).toEqual([c, b, a]);
    expect(ids((await get('/tanks?tier=1&sort=most-used-recent')).body)).toEqual([c, b, a]);
  });
});

describe('pages', () => {
  test('a page is the page size, the total is told, and the pages tile the list in order', async () => {
    const { connection, get } = setup();
    const owner = addUser(connection, { handle: 'ann' });
    const made = Array.from({ length: PAGE_SIZE * 2 + 5 }, (_, i) =>
      seedTank(connection, owner, { createdAt: NOW - i * 1000 }),
    );
    const first = (await get('/tanks?tier=1')).body;
    expect(first).toMatchObject({
      page: 1,
      pageSize: PAGE_SIZE,
      total: made.length,
      hasMore: true,
    });
    const second = (await get('/tanks?tier=1&page=2')).body;
    const third = (await get('/tanks?tier=1&page=3')).body;
    expect(second.hasMore).toBe(true);
    expect(third).toMatchObject({ page: 3, hasMore: false });
    expect(third.items).toHaveLength(5);
    expect([...ids(first), ...ids(second), ...ids(third)]).toEqual(made);
  });

  test('never says there is more past the last page that is answered', async () => {
    const { connection, get } = setup();
    const owner = addUser(connection, { handle: 'ann' });
    const count = MAX_PAGE * PAGE_SIZE + 1;
    connection.db.transaction((tx) => {
      for (let i = 0; i < count; i++) {
        const id = `t${i}`;
        tx.insert(tanks)
          .values({
            id,
            ownerId: owner,
            name: 'x',
            latestVersion: 1,
            createdAt: NOW - i,
            updatedAt: NOW,
          })
          .run();
        tx.insert(tankVersions)
          .values({
            tankId: id,
            version: 1,
            code: 'c',
            usableAsEnemy: true,
            usableByPlayer: false,
            publishedAt: NOW,
            tier: 1,
            stats: '{}',
            statsVersion: 1,
          })
          .run();
      }
    });
    const last = (await get(`/tanks?tier=1&page=${MAX_PAGE}`)).body;
    expect(last.total).toBe(count);
    expect(last.items).toHaveLength(PAGE_SIZE);
    expect(last.hasMore).toBe(false);
    expect((await get(`/tanks?tier=1&page=${MAX_PAGE + 1}`)).response.status).toBe(400);
  });

  test('a page past the end is an empty list, not an error', async () => {
    const { connection, get } = setup();
    seedTank(connection, addUser(connection, { handle: 'ann' }));
    const { response, body } = await get('/tanks?tier=1&page=9');
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ items: [], total: 1, hasMore: false });
  });

  test('an empty list is a 200 with no items', async () => {
    const { response, body } = await setup().get('/tanks?tier=6');
    expect(response.status).toBe(200);
    expect(body).toEqual({ page: 1, pageSize: PAGE_SIZE, total: 0, hasMore: false, items: [] });
  });
});

describe('one tank and its versions', () => {
  function published() {
    const made = setup();
    const owner = addUser(made.connection, { handle: 'ann' });
    const id = seedTank(made.connection, owner, {
      name: 'Pops',
      createdAt: NOW - 2 * DAY,
      updatedAt: NOW - DAY,
      versions: [
        { tier: 2, changeNote: null, at: NOW - 2 * DAY, stats: '{"enemy":{"tier":2}}' },
        { tier: 3, changeNote: 'More guns', at: NOW - DAY, stats: '{"enemy":{"tier":3}}' },
      ],
    });
    addUses(made.connection, id, TODAY, 3, { version: 2 });
    return { ...made, id };
  }

  test('shows the latest version, the list of versions with their notes, and the uses', async () => {
    const { get, id } = published();
    const { response, body } = await get(`/tanks/${id}`);
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      id,
      name: 'Pops',
      publisher: { id: expect.any(String), handle: 'ann' },
      latestVersion: 2,
      uses: { total: 3, recent: 3 },
      version: {
        version: 2,
        tier: 3,
        changeNote: 'More guns',
        publishedAt: NOW - DAY,
        stats: { enemy: { tier: 3 } },
      },
    });
    expect(body.versions).toEqual([
      {
        version: 1,
        changeNote: null,
        publishedAt: NOW - 2 * DAY,
        tier: 2,
        usableAsEnemy: true,
        usableByPlayer: false,
      },
      {
        version: 2,
        changeNote: 'More guns',
        publishedAt: NOW - DAY,
        tier: 3,
        usableAsEnemy: true,
        usableByPlayer: false,
      },
    ]);
  });

  test('shows an earlier version at its own address, with the same list', async () => {
    const { get, id } = published();
    const { body } = await get(`/tanks/${id}/versions/1`);
    expect(body.latestVersion).toBe(2);
    expect(body.version).toMatchObject({ version: 1, tier: 2, stats: { enemy: { tier: 2 } } });
    expect(body.versions).toHaveLength(2);
  });

  test('a tank has one address: a query part or a padded version number is refused or not found', async () => {
    const { get, id } = published();
    for (const path of [`/tanks/${id}?view=other`, `/tanks/${id}/versions/1?x=1`]) {
      const { response, body } = await get(path);
      expect(response.status, path).toBe(400);
      expect(body.error).toBe('bad_query');
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    expect((await get(`/tanks/${id}/versions/01`)).response.status).toBe(404);
  });

  test('a version that does not exist, an unknown tank and a bad address are 404', async () => {
    const { get, id } = published();
    for (const path of [
      `/tanks/${id}/versions/3`,
      `/tanks/${id}/versions/0`,
      `/tanks/${id}/versions/x`,
      `/tanks/${id}/versions/1.5`,
      '/tanks/nothing',
      `/tanks/${'a'.repeat(65)}`,
    ]) {
      const { response, body } = await get(path);
      expect(response.status, path).toBe(404);
      expect(body).toEqual({ error: 'not_found' });
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  });

  test('a removed tank is not there, at no address', async () => {
    const { connection, get } = setup();
    const moderator = addUser(connection, { role: 'moderator' });
    const id = seedTank(connection, addUser(connection, { handle: 'ann' }), { removed: moderator });
    expect((await get(`/tanks/${id}`)).response.status).toBe(404);
    expect((await get(`/tanks/${id}/versions/1`)).response.status).toBe(404);
  });

  test('a tank hidden from its author’s page is still shown', async () => {
    const { connection, get } = setup();
    const id = seedTank(connection, addUser(connection, { handle: 'ann' }), { hidden: true });
    expect((await get(`/tanks/${id}`)).response.status).toBe(200);
  });

  test('a deleted publisher shows no handle', async () => {
    const { connection, get } = setup();
    const id = seedTank(connection, addUser(connection, { deletedAt: NOW }));
    expect((await get(`/tanks/${id}`)).body.publisher).toEqual({ id: null, handle: null });
  });

  test('a stored version never gets a field the sender made up: only the columns are shown', async () => {
    const { get, id } = published();
    const { body } = await get(`/tanks/${id}`);
    expect(Object.keys(body.version).sort()).toEqual([
      'changeNote',
      'code',
      'fromLevel',
      'publishedAt',
      'stats',
      'statsVersion',
      'tier',
      'usableAsEnemy',
      'usableByPlayer',
      'version',
    ]);
  });
});

describe('a public read is open and cacheable, and never tied to a login', () => {
  const PUBLIC = (id: string) => ['/tanks?tier=1', `/tanks/${id}`, `/tanks/${id}/versions/1`];

  test('answers to any site, without credentials, and may be cached for a short time', async () => {
    const { connection, app } = setup();
    const id = seedTank(connection, addUser(connection, { handle: 'ann' }));
    for (const path of PUBLIC(id)) {
      const response = await app.request(path, { headers: { Origin: 'https://anywhere.example' } });
      expect(response.status, path).toBe(200);
      expect(response.headers.get('access-control-allow-origin'), path).toBe('*');
      expect(response.headers.get('access-control-allow-credentials'), path).toBeNull();
      expect(response.headers.get('cache-control'), path).toBe('public, s-maxage=60');
      expect(response.headers.get('set-cookie'), path).toBeNull();
      expect(response.headers.get('vary'), path).toBeNull();
      expect(response.headers.get('x-content-type-options'), path).toBe('nosniff');
      expect(response.headers.get('content-security-policy'), path).toContain("default-src 'none'");
      expect(response.headers.get('content-type'), path).toContain('application/json');
    }
  });

  test('an error is never cacheable, but still open to read', async () => {
    const { app } = setup();
    for (const path of ['/tanks?tier=0', '/tanks/unknown']) {
      const response = await app.request(path);
      expect(response.status >= 400, path).toBe(true);
      expect(response.headers.get('cache-control'), path).toBe('no-store');
      expect(response.headers.get('access-control-allow-origin'), path).toBe('*');
    }
  });

  test('the answer is the same with or without a cookie or an authorization header', async () => {
    const { connection, get } = setup();
    const id = seedTank(connection, addUser(connection, { handle: 'ann' }));
    for (const path of PUBLIC(id)) {
      const plain = await get(path);
      const withLogin = await get(path, {
        Cookie: '__Host-soaptank_session=abc',
        Authorization: 'Bearer abc',
      });
      expect(withLogin.text, path).toBe(plain.text);
      expect(withLogin.response.headers.get('cache-control'), path).toBe(
        plain.response.headers.get('cache-control'),
      );
      expect(withLogin.response.headers.get('set-cookie'), path).toBeNull();
    }
  });

  test('a preflight is answered for any origin, with no credentials', async () => {
    const { app } = setup();
    const response = await app.request('/tanks?tier=1', {
      method: 'OPTIONS',
      headers: { Origin: 'https://anywhere.example', 'Access-Control-Request-Method': 'GET' },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
    expect(response.headers.get('access-control-allow-methods')).not.toContain('POST');
    // Never cached, and with the same plain-data headers as every other answer.
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
  });

  test('a change is not a public read: no route takes one', async () => {
    const { app } = setup();
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
      expect((await app.request('/tanks?tier=1', { method })).status, method).toBe(404);
  });

  test('the tank table is untouched by any read', async () => {
    const { connection, get } = setup();
    const id = seedTank(connection, addUser(connection, { handle: 'ann' }));
    const before = JSON.stringify(connection.db.select().from(tanks).all());
    for (const path of PUBLIC(id)) await get(path);
    expect(JSON.stringify(connection.db.select().from(tanks).all())).toBe(before);
    expect(connection.db.select().from(users).all()).toHaveLength(1);
  });
});
