import { describe, expect, test } from 'bun:test';
import {
  communityTanks,
  LIBRARY_SOURCE,
  SUBSCRIBED_SOURCE,
  WEEKLY_PACK_SOURCE,
  type EnemySources,
} from '../src/game/core/enemy-sources';
import {
  ownTankReports,
  rosterReports,
  subscriptionReports,
} from '../src/game/core/feedback-tank-reasons';
import { libraryEnemies } from '../src/game/core/library-enemy';
import { Random } from '../src/game/core/math';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { TankDesign } from '../src/game/core/types';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import { subscriptionDesign, subscribedEnemyDesigns } from '../src/game/services/workshop-library';
import { withRoles } from '../src/game/services/tank-code-build';
import { UnitRoster } from '../src/game/simulation/waves';
import { World, emptyInput } from '../src/game/simulation/world';
import { fingerprint } from '../tools/recorded-runs/fingerprint';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const parts = [part(1003), part(2001, 500)];
const ENEMY = encodeBuildCode({ enemy: true, player: false, parts });
const PLAYER = encodeBuildCode({ enemy: false, player: true, parts });
const BOTH = encodeBuildCode({ enemy: true, player: true, parts });
const sub = (id: string, over: Partial<Subscription> = {}): Subscription => ({
  id,
  version: 2,
  code: ENEMY,
  name: `Tank ${id}`,
  handle: 'SENTINEL-handle',
  publisherId: 'SENTINEL-publisher',
  latestVersion: 3,
  seenVersion: 2,
  uses: 1,
  ...over,
});
const SUBS: Subscription[] = [
  sub('chosen'),
  sub('pack-a', { pack: '2026-12-04' }),
  sub('player-code', { code: PLAYER }),
  sub('both-code', { code: BOTH }),
  sub('broken', { code: 'not-a-code' }),
  sub('gone', { handle: null, publisherId: undefined }),
  sub('pack-player', { code: PLAYER, pack: '2026-12-04' }),
];

const base = (id: string): TankDesign => ({
  ...STARTER,
  id,
  name: id,
  author: 'SENTINEL-author',
});
const OWN: TankDesign[] = [
  withRoles(base('L1'), { enemy: false, player: true }),
  withRoles(base('L2'), { enemy: true, player: true }),
  withRoles(base('L3'), { enemy: true, player: false }),
  { ...ENEMIES[0], id: 'L4', name: 'No code' },
];

const ids = (list: readonly { id: string }[]) => list.map((tank) => tank.id);
const choice = (mix: EnemySources['mix'], ...sources: string[]): EnemySources => ({ mix, sources });
const ALL_ON = choice('mixed', LIBRARY_SOURCE, SUBSCRIBED_SOURCE, WEEKLY_PACK_SOURCE);

describe('own tank reports', () => {
  test('yes and enemy-form ids are what the pool takes, in library order', () => {
    const reports = ownTankReports(OWN, choice('mixed', LIBRARY_SOURCE));
    const fights = reports.filter((r) => r.enemy !== 'no').map((r) => r.id);
    expect(fights).toEqual(ids(libraryEnemies(OWN)));
    expect(fights).toEqual(ids(communityTanks(choice('mixed', LIBRARY_SOURCE), OWN)));
    expect(reports.map((r) => [r.id, r.enemy, r.reason])).toEqual([
      ['L1', 'no', 'avatar-only'],
      ['L2', 'enemy-form', undefined],
      ['L3', 'yes', undefined],
      ['L4', 'yes', undefined],
    ]);
    expect(reports[0]).toMatchObject({ name: 'L1', avatar: true, tier: OWN[0].classId });
  });

  test('a built-in mix and a switched-off source keep every tank out', () => {
    for (const [sources, reason] of [
      [choice('builtin'), 'mix-builtin'],
      [choice('builtin', LIBRARY_SOURCE), 'mix-builtin'],
      [choice('mixed', SUBSCRIBED_SOURCE), 'source-off'],
      [choice('community'), 'source-off'],
    ] as const) {
      const reports = ownTankReports(OWN, sources);
      expect(reports.every((r) => r.enemy === 'no' && r.reason === reason)).toBe(true);
      expect(communityTanks(sources, OWN)).toEqual([]);
    }
  });
});

describe('subscription reports', () => {
  const held = (reports: ReturnType<typeof subscriptionReports>) =>
    reports.filter((r) => r.enemy === 'yes').map((r) => `workshop:${r.id}`);

  test('each reason, from the code paths that apply it', () => {
    const reports = subscriptionReports(SUBS, ALL_ON, subscriptionDesign);
    expect(Object.fromEntries(reports.map((r) => [r.id, [r.enemy, r.reason]]))).toEqual({
      chosen: ['yes', undefined],
      'pack-a': ['yes', undefined],
      'player-code': ['no', 'not-enemy-code'],
      'both-code': ['yes', undefined],
      broken: ['no', 'undecodable'],
      gone: ['yes', undefined],
      'pack-player': ['no', 'not-enemy-code'],
    });
    expect(reports.find((r) => r.id === 'gone')).toMatchObject({ deleted: true, pack: false });
    expect(reports.find((r) => r.id === 'pack-a')).toMatchObject({
      pack: true,
      version: 2,
      latestVersion: 3,
      name: 'Tank pack-a',
    });
    // The tier comes from the design; a code that cannot be read has none.
    expect(reports.find((r) => r.id === 'chosen')!.tier).toBe(subscriptionDesign(SUBS[0])!.classId);
    expect(reports.find((r) => r.id === 'broken')!.tier).toBeUndefined();
  });

  test('sources and mix explain the rest', () => {
    const byId = (sources: EnemySources) =>
      Object.fromEntries(
        subscriptionReports(SUBS, sources).map((r) => [r.id, [r.enemy, r.reason]]),
      );
    expect(byId(choice('builtin', SUBSCRIBED_SOURCE)).chosen).toEqual(['no', 'mix-builtin']);
    // The pack's tanks need the weekly pack source, the others the subscribed one.
    const subscribedOnly = byId(choice('mixed', SUBSCRIBED_SOURCE));
    expect(subscribedOnly.chosen).toEqual(['yes', undefined]);
    expect(subscribedOnly['pack-a']).toEqual(['no', 'source-off']);
    const packOnly = byId(choice('community', WEEKLY_PACK_SOURCE));
    expect(packOnly.chosen).toEqual(['no', 'source-off']);
    expect(packOnly['pack-a']).toEqual(['yes', undefined]);
  });

  test('parity: the fighting ids are what subscribedEnemyDesigns gives, by scope', () => {
    const cases: [EnemySources, 'all' | 'chosen' | 'pack' | null][] = [
      [ALL_ON, 'all'],
      [choice('mixed', SUBSCRIBED_SOURCE), 'chosen'],
      [choice('community', WEEKLY_PACK_SOURCE), 'pack'],
      [choice('mixed', LIBRARY_SOURCE), null],
      [choice('builtin', SUBSCRIBED_SOURCE, WEEKLY_PACK_SOURCE), null],
    ];
    for (const [sources, scope] of cases) {
      const expected = scope ? ids(subscribedEnemyDesigns(SUBS, scope)) : [];
      expect(held(subscriptionReports(SUBS, sources))).toEqual(expected);
    }
    // What the run's pool takes is the same set.
    const pool = communityTanks(
      ALL_ON,
      [],
      subscribedEnemyDesigns(SUBS, 'chosen'),
      subscribedEnemyDesigns(SUBS, 'pack'),
    );
    expect(held(subscriptionReports(SUBS, ALL_ON)).sort()).toEqual(ids(pool).sort());
  });
});

describe('a continued run keeps its own pool', () => {
  // The run began with L2, L3, the chosen subscription and a tank (`L5`, `gone-sub`) that the
  // profile has lost since. The profile gained `L6` and the subscription `new-sub`.
  const START_OWN = [OWN[0], OWN[1], OWN[2], withRoles(base('L5'), { enemy: true, player: false })];
  const START_SUBS = [SUBS[0], SUBS[2], sub('gone-sub')];
  const TODAY_OWN = [OWN[0], OWN[1], OWN[2], withRoles(base('L6'), { enemy: true, player: false })];
  const TODAY_SUBS = [SUBS[0], SUBS[2], sub('new-sub')];
  const sources = choice('mixed', LIBRARY_SOURCE, SUBSCRIBED_SOURCE);
  const pool = communityTanks(
    sources,
    START_OWN,
    subscribedEnemyDesigns(START_SUBS, 'chosen'),
    subscribedEnemyDesigns(START_SUBS, 'pack'),
  );
  const run = {
    enemySources: sources,
    localTanks: pool,
  };
  const verdicts = (reports: readonly { id: string; enemy: string; reason?: string }[]) =>
    Object.fromEntries(reports.map((r) => [r.id, [r.enemy, r.reason]]));

  test('own tanks: the pool decides, new ones are added-since, lost ones removedSince', () => {
    expect(pool.map((t) => t.id)).toContain('L5');
    // Today's sources are off, the run's are on: the run's win.
    const reports = ownTankReports(TODAY_OWN, choice('builtin'), run);
    expect(verdicts(reports)).toEqual({
      L1: ['no', 'avatar-only'],
      L2: ['enemy-form', undefined],
      L3: ['yes', undefined],
      L6: ['no', 'added-since'],
      L5: ['yes', undefined],
    });
    expect(reports.find((r) => r.id === 'L5')).toMatchObject({ removedSince: true, name: 'L5' });
    expect(reports.filter((r) => r.removedSince).length).toBe(1);
    // Without a run, today's library and sources decide, as before.
    expect(verdicts(ownTankReports(TODAY_OWN, sources))['L6']).toEqual(['yes', undefined]);
  });

  test('subscriptions: the pool decides, new ones are added-since, lost ones removedSince', () => {
    const reports = subscriptionReports(TODAY_SUBS, choice('builtin'), subscriptionDesign, run);
    expect(verdicts(reports)).toEqual({
      chosen: ['yes', undefined],
      'player-code': ['no', 'not-enemy-code'],
      'new-sub': ['no', 'added-since'],
      'gone-sub': ['yes', undefined],
    });
    const gone = reports.find((r) => r.id === 'gone-sub')!;
    expect(gone.removedSince).toBe(true);
    expect('version' in gone).toBe(false);
  });

  test('a subscription in the saved pool fights, whatever pack flag it has today', () => {
    const chosenAtStart = [sub('flip')];
    const packAtStart = [sub('flip', { pack: '2026-12-04' })];
    const poolOf = (starts: Subscription[], runSources: EnemySources) =>
      communityTanks(
        runSources,
        [],
        subscribedEnemyDesigns(starts, 'chosen'),
        subscribedEnemyDesigns(starts, 'pack'),
      );
    // Chosen when the run started (weekly pack source off), a pack tank today.
    const subscribedOnly = choice('mixed', SUBSCRIBED_SOURCE);
    const chosenPool = poolOf(chosenAtStart, subscribedOnly);
    expect(chosenPool.map((t) => t.id)).toContain('workshop:flip');
    expect(
      verdicts(
        subscriptionReports(packAtStart, choice('builtin'), subscriptionDesign, {
          enemySources: subscribedOnly,
          localTanks: chosenPool,
        }),
      ),
    ).toEqual({ flip: ['yes', undefined] });
    // The reverse: a pack tank when the run started (subscribed source off), chosen today.
    const packOnly = choice('mixed', WEEKLY_PACK_SOURCE);
    const packPool = poolOf(packAtStart, packOnly);
    expect(packPool.map((t) => t.id)).toContain('workshop:flip');
    expect(
      verdicts(
        subscriptionReports(chosenAtStart, choice('builtin'), subscriptionDesign, {
          enemySources: packOnly,
          localTanks: packPool,
        }),
      ),
    ).toEqual({ flip: ['yes', undefined] });
    // Not in the pool: today's flag names the source that left it out.
    expect(
      verdicts(
        subscriptionReports(packAtStart, choice('builtin'), subscriptionDesign, {
          enemySources: subscribedOnly,
          localTanks: [],
        }),
      ),
    ).toEqual({ flip: ['no', 'source-off'] });
  });

  test('a source the run had off stays that reason for every tank', () => {
    const off = { ...run, enemySources: choice('mixed', SUBSCRIBED_SOURCE), localTanks: [] };
    expect(ownTankReports(TODAY_OWN, ALL_ON, off).every((r) => r.reason === 'source-off')).toBe(
      true,
    );
  });

  test('the run input leaves no author, handle or publisher id', () => {
    const text = JSON.stringify([
      ownTankReports(TODAY_OWN, ALL_ON, run),
      subscriptionReports(TODAY_SUBS, ALL_ON, subscriptionDesign, run),
    ]);
    expect(text).not.toContain('SENTINEL');
    for (const key of ['author', 'handle', 'publisher']) expect(text).not.toContain(key);
  });
});

describe('roster fallbacks', () => {
  test('a built-in stand-in is flagged and listed; loaded keys are not', () => {
    const roster = new UnitRoster(new Random(781));
    expect(roster.standIns.size).toBe(0);
    const [stand] = roster.tanksFor('Tier7Unit');
    const report = rosterReports(roster);
    expect(report.find((r) => r.key === 'Tier7Unit')).toEqual({
      key: 'Tier7Unit',
      tanks: [stand.id],
      fallback: 'builtin',
    });
    expect(report.filter((r) => r.fallback).length).toBe(1);
    expect(roster.standIns.size).toBe(1);
    // The first load of the after-boss batch replaces the stand-in.
    roster.update(1, true);
    expect(roster.standIns.has('Tier7Unit')).toBe(false);
    expect(rosterReports(roster).some((r) => r.fallback)).toBe(false);
  });

  test('a community-only run flags the best-fit stand-in under its key', () => {
    const local: TankDesign = { ...ENEMIES[0], id: 'L9', name: 'Mine', avatar: false };
    const roster = new UnitRoster(new Random(5), [local], 'community');
    const key = ['Tier8Unit', 'Tier7Unit', 'HeavyFighter'].find((k) => !roster.units.has(k))!;
    roster.tanksFor(key);
    const entry = rosterReports(roster).find((r) => r.key === key)!;
    expect(entry.fallback).toBe('community-best-fit');
    expect(entry.tanks).toEqual(['L9']);
    expect(roster.units.has(key)).toBe(false);
  });

  test('a restored roster starts with no record', () => {
    const roster = new UnitRoster(new Random(781));
    roster.tanksFor('Tier7Unit');
    roster.restore(roster.snapshot());
    expect(roster.standIns.size).toBe(0);
  });
});

describe('reading changes nothing', () => {
  test('building the reports leaves the World and its random words alone', () => {
    const make = () => {
      const world = new World(
        [ENEMIES[0]],
        [],
        5,
        undefined,
        undefined,
        [OWN[1]],
        undefined,
        false,
        false,
        ALL_ON,
      );
      return world;
    };
    const words = (w: World) => [w.rng.state, w.suggestRng.state, w.pinataRng.state];
    const quiet = make();
    const read = make();
    for (let i = 0; i < 40; i++) {
      quiet.step(emptyInput());
      read.step(emptyInput());
      ownTankReports(OWN, ALL_ON);
      subscriptionReports(SUBS, ALL_ON, subscriptionDesign);
      rosterReports(read.roster);
    }
    expect(fingerprint(read)).toEqual(fingerprint(quiet));
    expect(words(read)).toEqual(words(quiet));
    expect([...read.roster.units]).toEqual([...quiet.roster.units]);
  });

  test('no author, handle or publisher id reaches the output', () => {
    const text = JSON.stringify([
      ownTankReports(OWN, ALL_ON),
      subscriptionReports(SUBS, ALL_ON, subscriptionDesign),
      rosterReports(new UnitRoster(new Random(1))),
    ]);
    expect(text).not.toContain('SENTINEL');
    for (const key of ['author', 'handle', 'publisher']) expect(text).not.toContain(key);
  });
});
