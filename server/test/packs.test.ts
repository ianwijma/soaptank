import { afterEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import { JOBS } from '../src/jobs';
import { rollUpUses } from '../src/jobs/rollup';
import { WEEKLY_PACK_KIND, buildWeeklyPacks, dueAt, latestDue } from '../src/jobs/weekly-pack';
import { packEntries, packs, tankVersions, tanks, useCounts } from '../src/schema';
import { SETTINGS, getSetting, setSetting } from '../src/settings';
import { NOW, TEST_AUTH, addTank, addUser, throwawayDatabase } from './helpers';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** The Friday the tests build for: 2026-12-11, due at 06:00 UTC. */
const WEEK = '2026-12-11';
const FRIDAY = dueAt(WEEK);

const open: Connection[] = [];
afterEach(() => {
  for (const connection of open.splice(0)) connection.close();
});

function world() {
  const connection = throwawayDatabase();
  open.push(connection);
  const owner = addUser(connection, { handle: 'ann' });
  // The helper publishes at NOW (a Monday, 2026-12-07): the first Friday after it is WEEK.
  const tank = (values: Parameters<typeof addTank>[2] = {}) => addTank(connection, owner, values);
  const uses = (
    tankId: string,
    day: string,
    count: number,
    kind: 'chosen' | 'pack' = 'chosen',
    version = 1,
  ) => connection.db.insert(useCounts).values({ tankId, version, day, kind, count }).run();
  const version = (tankId: string, number: number, publishedAt: number, enemy = true) =>
    connection.db
      .insert(tankVersions)
      .values({
        tankId,
        version: number,
        code: `ST2.v${number}`,
        usableAsEnemy: enemy,
        usableByPlayer: false,
        publishedAt,
        tier: 1,
        stats: '{}',
        statsVersion: 1,
      })
      .run();
  const remove = (tankId: string) =>
    connection.db
      .update(tanks)
      .set({ removedAt: NOW, removedBy: owner })
      .where(eq(tanks.id, tankId))
      .run();
  const build = (now = FRIDAY) => buildWeeklyPacks(connection, now);
  const entries = () =>
    connection.db
      .select()
      .from(packEntries)
      .all()
      .sort((a, b) => a.tier - b.tier || a.rank - b.rank);
  const ranked = () => entries().map((e) => `${e.tier}:${e.rank}:${e.tankId}`);
  const read = async (path: string, now = FRIDAY) => {
    const app = createApp(connection, { now: () => now, auth: TEST_AUTH });
    const response = await app.request(path);
    return { response, body: (await response.json()) as any };
  };
  return { connection, owner, tank, uses, version, remove, build, entries, ranked, read };
}

describe('when a pack is due', () => {
  test('the most recent Friday 06:00 UTC that is not after the clock', () => {
    const at = (iso: string) => new Date(latestDue(Date.parse(iso))).toISOString();
    expect(at('2026-12-11T06:00:00Z')).toBe('2026-12-11T06:00:00.000Z');
    expect(at('2026-12-11T05:59:59.999Z')).toBe('2026-12-04T06:00:00.000Z');
    expect(at('2026-12-11T23:59:00Z')).toBe('2026-12-11T06:00:00.000Z');
    expect(at('2026-12-13T12:00:00Z')).toBe('2026-12-11T06:00:00.000Z');
    expect(at('2026-12-17T23:59:00Z')).toBe('2026-12-11T06:00:00.000Z');
    expect(at('2026-12-18T06:00:00Z')).toBe('2026-12-18T06:00:00.000Z');
  });
});

describe('building the weekly pack', () => {
  test('ranks each tier by the uses the player chose in the seven days before the Friday', () => {
    const { tank, uses, build, ranked } = world();
    const a = tank({ tier: 1 });
    const b = tank({ tier: 1 });
    const c = tank({ tier: 2 });
    uses(a, '2026-12-05', 3);
    uses(b, '2026-12-08', 5);
    uses(c, '2026-12-10', 1);
    expect(build()).toEqual({ built: [WEEK], empty: [] });
    expect(ranked()).toEqual([`1:1:${b}`, `1:2:${a}`, `2:1:${c}`]);
  });

  test('counts the first day of the window and not the Friday or the day before the window', () => {
    const { tank, uses, build, ranked } = world();
    const edge = tank();
    const early = tank();
    const late = tank();
    uses(edge, '2026-12-04', 1); // seven days before: in
    uses(early, '2026-12-03', 9); // one day too early
    uses(late, '2026-12-11', 9); // the Friday itself: not yet
    build();
    expect(ranked()).toEqual([`1:1:${edge}`]);
  });

  test('leaves out uses that came from a pack, a tank with no use of its own choosing, a removed tank and a tank that is not an enemy', () => {
    const { tank, uses, remove, build, ranked } = world();
    const fromPack = tank();
    tank(); // no use at all
    const removed = tank();
    const playerOnly = tank({ enemy: false, player: true });
    const good = tank();
    uses(fromPack, '2026-12-08', 50, 'pack');
    uses(removed, '2026-12-08', 50);
    uses(playerOnly, '2026-12-08', 50);
    uses(good, '2026-12-08', 1);
    remove(removed);
    build();
    expect(ranked()).toEqual([`1:1:${good}`]);
  });

  test('ties go to the higher overall use, then the tank published first, then the id', () => {
    const { connection, tank, uses, build, ranked } = world();
    const popular = tank();
    const old = tank();
    const newer = tank();
    const [first, second] = [tank(), tank()].sort();
    for (const id of [popular, old, newer, first!, second!]) uses(id, '2026-12-08', 2);
    uses(popular, '2026-10-01', 40); // overall use before the week
    uses(popular, '2026-12-11', 99); // after the window: not overall use "up to then"
    connection.db
      .update(tanks)
      .set({ createdAt: NOW - 3 * DAY })
      .where(eq(tanks.id, old))
      .run();
    connection.db
      .update(tanks)
      .set({ createdAt: NOW - 1 * DAY })
      .where(eq(tanks.id, first!))
      .run();
    connection.db
      .update(tanks)
      .set({ createdAt: NOW - 1 * DAY })
      .where(eq(tanks.id, second!))
      .run();
    build();
    expect(ranked()).toEqual([
      `1:1:${popular}`,
      `1:2:${old}`,
      `1:3:${first}`,
      `1:4:${second}`,
      `1:5:${newer}`,
    ]);
  });

  test('takes as many of a tier as the setting says, and keeps that number with the pack', () => {
    const { connection, owner, tank, uses, build, entries } = world();
    for (let i = 0; i < 4; i++) uses(tank(), '2026-12-08', 10 - i);
    setSetting(connection, 'tanks-per-tier', 3, owner, NOW);
    build();
    expect(entries().map((e) => e.rank)).toEqual([1, 2, 3]);
    expect(connection.db.select().from(packs).get()?.perTier).toBe(3);
  });

  test('the setting starts at 10 and the owner can change it like the other settings', () => {
    const { connection } = world();
    expect(SETTINGS['tanks-per-tier'].default).toBe(10);
    expect(getSetting(connection, 'tanks-per-tier')).toBe(10);
  });

  test('freezes the pack: name, publisher handle, code and the version it was built with', () => {
    const { connection, tank, uses, version, build, read } = world();
    const id = tank({ name: 'Kettle' });
    uses(id, '2026-12-08', 4);
    version(id, 2, FRIDAY - HOUR);
    build();
    const entry = connection.db.select().from(packEntries).get();
    expect(entry).toMatchObject({
      tankId: id,
      version: 2,
      name: 'Kettle',
      publisherHandle: 'ann',
      code: 'ST2.v2',
    });
    // A later version, and a later change of the tank, do not touch the pack.
    version(id, 3, FRIDAY + DAY);
    connection.db.update(tanks).set({ latestVersion: 3 }).where(eq(tanks.id, id)).run();
    expect(connection.db.select().from(packEntries).get()).toEqual(entry!);
    return read(`/packs/${WEEK}`).then(({ body }) => {
      expect(body.tiers[0].tanks[0]).toMatchObject({ id, version: 2, code: 'ST2.v2' });
    });
  });

  test('uses the version of that moment when the pack is built late', () => {
    const { tank, uses, version, build, entries } = world();
    const id = tank();
    uses(id, '2026-12-08', 4);
    version(id, 2, FRIDAY + DAY); // published after the Friday
    build(FRIDAY + 2 * DAY);
    expect(entries().map((e) => [e.tankId, e.version])).toEqual([[id, 1]]);
  });

  test('a tank whose version of that moment is not an enemy is out', () => {
    const { tank, uses, version, build, entries } = world();
    const id = tank();
    uses(id, '2026-12-08', 4);
    version(id, 2, FRIDAY - HOUR, false);
    build();
    expect(entries()).toEqual([]);
  });

  test('a hidden tank is still eligible (UNCONFIRMED: the plan says it stays in packs)', () => {
    const { connection, tank, uses, build, ranked } = world();
    const id = tank();
    connection.db
      .update(tanks)
      .set({ hiddenFromPublisherPage: true })
      .where(eq(tanks.id, id))
      .run();
    uses(id, '2026-12-08', 1);
    build();
    expect(ranked()).toEqual([`1:1:${id}`]);
  });
});

describe('running the build again', () => {
  test('the same clock twice gives the same pack and builds nothing the second time', () => {
    const { connection, tank, uses, build, entries } = world();
    uses(tank(), '2026-12-08', 4);
    uses(tank({ tier: 2 }), '2026-12-09', 2);
    expect(build().built).toEqual([WEEK]);
    const packRows = connection.db.select().from(packs).all();
    const entryRows = entries();
    expect(build()).toEqual({ built: [], empty: [] });
    expect(connection.db.select().from(packs).all()).toEqual(packRows);
    expect(entries()).toEqual(entryRows);
  });

  test('one second before 06:00 on the Friday nothing of that week is built', () => {
    const { tank, uses, build } = world();
    uses(tank(), '2026-12-08', 4);
    // The Friday before has no tank yet (the tank was published on the Monday between).
    expect(build(FRIDAY - 1000)).toEqual({ built: [], empty: ['2026-12-04'] });
    expect(build(FRIDAY)).toEqual({ built: [WEEK], empty: [] });
  });

  test('a build after the weekend is the same as on the Friday', () => {
    const a = world();
    const b = world();
    for (const w of [a, b]) {
      const id = w.tank({ id: 'same-tank' });
      w.uses(id, '2026-12-08', 4);
    }
    a.build(FRIDAY);
    b.build(FRIDAY + 2 * DAY);
    const strip = (rows: ReturnType<typeof a.entries>) => rows.map(({ packId, ...rest }) => rest);
    expect(strip(b.entries())).toEqual(strip(a.entries()));
  });

  test('catches up the weeks missed, oldest first, each with its own days', () => {
    const { tank, uses, build, ranked, connection } = world();
    const first = tank();
    const mid = tank();
    const last = tank();
    uses(first, '2026-12-09', 5); // week of 2026-12-11
    uses(mid, '2026-12-16', 5); // week of 2026-12-18
    uses(last, '2026-12-23', 5); // week of 2026-12-25
    expect(build(dueAt('2026-12-11'))).toEqual({ built: ['2026-12-11'], empty: [] });
    // The server was down for two weeks.
    expect(build(dueAt('2026-12-25') + 3 * DAY)).toEqual({
      built: ['2026-12-18', '2026-12-25'],
      empty: [],
    });
    expect(
      connection.db
        .select()
        .from(packs)
        .all()
        .map((p) => p.week)
        .sort(),
    ).toEqual(['2026-12-11', '2026-12-18', '2026-12-25']);
    expect(ranked().length).toBe(3);
    expect(build(dueAt('2026-12-25') + 3 * DAY)).toEqual({ built: [], empty: [] });
  });

  test('with no pack yet only the latest due week is built', () => {
    const { tank, uses, build } = world();
    uses(tank(), '2026-12-02', 1);
    uses(tank(), '2026-12-09', 1);
    expect(build(dueAt('2026-12-25'))).toEqual({ built: [], empty: ['2026-12-25'] });
  });

  test('a week with no tank to put in makes no pack and is reported', () => {
    const { connection, build } = world();
    expect(build()).toEqual({ built: [], empty: [WEEK] });
    expect(connection.db.select().from(packs).all()).toEqual([]);
  });

  test('a clock before the last pack builds nothing', () => {
    const { tank, uses, build } = world();
    uses(tank(), '2026-12-09', 1);
    expect(build().built).toEqual([WEEK]);
    expect(build(FRIDAY - 14 * DAY)).toEqual({ built: [], empty: [] });
  });

  test('a week with no tank in the middle of a catch-up is reported and the others are built', () => {
    const { tank, uses, build } = world();
    uses(tank(), '2026-12-09', 1); // week of 2026-12-11
    uses(tank(), '2026-12-23', 1); // week of 2026-12-25
    expect(build().built).toEqual([WEEK]);
    expect(build(dueAt('2026-12-25') + DAY)).toEqual({
      built: ['2026-12-25'],
      empty: ['2026-12-18'],
    });
  });

  test('a Friday on New Year’s Day is a week like any other', () => {
    const { tank, uses, build, connection } = world();
    // 2027-01-01 is a Friday; its days are 2026-12-25 to 2026-12-31.
    expect(new Date('2027-01-01T00:00:00Z').getUTCDay()).toBe(5);
    uses(tank(), '2026-12-31', 3);
    uses(tank(), '2027-01-01', 9); // the Friday itself: not in its own week
    expect(build(dueAt('2027-01-01'))).toEqual({ built: ['2027-01-01'], empty: [] });
    expect(connection.db.select().from(packEntries).all()).toHaveLength(1);
  });

  test('a week the roll-up has already folded cannot be ranked and is not built wrong', () => {
    const { connection, tank, uses, build } = world();
    uses(tank(), '2026-12-09', 5);
    expect(build().built).toEqual([WEEK]);
    // Five weeks pass with no run; the roll-up folds the days of the first of them away.
    uses(tank(), '2027-01-06', 1); // week of 2027-01-08
    uses(tank(), '2027-01-12', 1); // week of 2027-01-15
    const late = dueAt('2027-01-15') + DAY;
    rollUpUses(connection, late);
    const result = build(late);
    expect(result.built).toEqual(['2027-01-08', '2027-01-15']);
    expect(result.empty).toEqual(['2026-12-18', '2026-12-25', '2027-01-01']);
  });

  test('the job is registered under its name and takes the clock it is given', () => {
    const { connection, tank, uses } = world();
    uses(tank(), '2026-12-08', 1);
    expect(JOBS['weekly-pack']!({ connection, now: FRIDAY })).toEqual({ built: [WEEK], empty: [] });
    expect(connection.db.select().from(packs).get()?.kind).toBe(WEEKLY_PACK_KIND);
  });
});

describe('reading the packs', () => {
  test('lists the weeks, the newest first', async () => {
    const { tank, uses, build, read } = world();
    uses(tank(), '2026-12-09', 1);
    uses(tank(), '2026-12-16', 1);
    build();
    const nextFriday = dueAt('2026-12-18');
    build(nextFriday);
    const { response, body } = await read('/packs');
    expect(response.status).toBe(200);
    expect(body.items.map((i: { week: string }) => i.week)).toEqual(['2026-12-18', WEEK]);
    expect(body.items[0]).toEqual({
      week: '2026-12-18',
      perTier: 10,
      builtAt: nextFriday,
      tanks: 1,
    });
    expect(response.headers.get('Cache-Control')).toBe('public, s-maxage=60');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  test('one pack, by its date: tiers in order, ranked, the way the pack froze them', async () => {
    const { tank, uses, build, read } = world();
    const a = tank({ name: 'Anvil', tier: 2 });
    const b = tank({ name: 'Bell', tier: 1 });
    const c = tank({ name: 'Cog', tier: 1 });
    uses(a, '2026-12-08', 9);
    uses(b, '2026-12-08', 3);
    uses(c, '2026-12-08', 4);
    build();
    const { response, body } = await read(`/packs/${WEEK}`);
    expect(response.status).toBe(200);
    expect(body.week).toBe(WEEK);
    expect(body.perTier).toBe(10);
    expect(body.tiers.map((t: { tier: number }) => t.tier)).toEqual([1, 2]);
    expect(
      body.tiers[0].tanks.map((t: { name: string; rank: number }) => [t.rank, t.name]),
    ).toEqual([
      [1, 'Cog'],
      [2, 'Bell'],
    ]);
    expect(body.tiers[1].tanks[0]).toMatchObject({
      id: a,
      version: 1,
      name: 'Anvil',
      code: 'ST2.example',
      publisher: { handle: 'ann' },
    });
    expect(response.headers.get('Cache-Control')).toBe('public, s-maxage=86400');
  });

  test('a removed tank leaves the pack when it is read, and comes back when it is restored', async () => {
    const { connection, tank, uses, remove, build, read } = world();
    const a = tank();
    const b = tank();
    uses(a, '2026-12-08', 9);
    uses(b, '2026-12-08', 3);
    build();
    remove(a);
    expect(
      (await read(`/packs/${WEEK}`)).body.tiers[0].tanks.map((t: { id: string }) => t.id),
    ).toEqual([b]);
    expect((await read('/packs')).body.items[0].tanks).toBe(1);
    connection.db
      .update(tanks)
      .set({ removedAt: null, removedBy: null })
      .where(eq(tanks.id, a))
      .run();
    expect(
      (await read(`/packs/${WEEK}`)).body.tiers[0].tanks.map((t: { id: string }) => t.id),
    ).toEqual([a, b]);
  });

  test('a deleted publisher shows with no handle, as the pack copy says', async () => {
    const { connection, tank, uses, build, read } = world();
    uses(tank(), '2026-12-08', 1);
    build();
    connection.db.update(packEntries).set({ publisherHandle: null }).run();
    // Neither a handle nor an id: a deleted account has no page (decision 73).
    expect((await read(`/packs/${WEEK}`)).body.tiers[0].tanks[0].publisher).toEqual({
      id: null,
      handle: null,
    });
  });

  test('refuses an address that is not a date, has no pack, or has a query part', async () => {
    const { tank, uses, build, read } = world();
    uses(tank(), '2026-12-08', 1);
    build();
    for (const path of [
      '/packs/latest',
      '/packs/2026-13-40',
      '/packs/2026-02-31',
      '/packs/20261211',
      '/packs/2026-12-11x',
    ]) {
      const { response, body } = await read(path);
      expect(response.status, path).toBe(400);
      expect(body.error).toBe('bad_week');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    const missing = await read('/packs/2026-12-18');
    expect(missing.response.status).toBe(404);
    expect(missing.response.headers.get('Cache-Control')).toBe('no-store');
    expect((await read(`/packs/${WEEK}?x=1`)).response.status).toBe(400);
    expect((await read('/packs?page=2')).response.status).toBe(400);
  });
});
