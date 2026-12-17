import { describe, expect, test } from 'bun:test';
import { enemyPool } from '../src/game/core/enemy-pool';
import {
  communityTanks,
  DEFAULT_ENEMY_SOURCES,
  LIBRARY_SOURCE,
  SUBSCRIBED_SOURCE,
  validEnemySources,
  WEEKLY_PACK_SOURCE,
  withLibrary,
  withSubscribed,
  withWeeklyPack,
  type EnemySources,
} from '../src/game/core/enemy-sources';
import { validateProfile } from '../src/game/core/profile-validation';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import { usesOfDesigns } from '../src/game/core/use-reports';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { World } from '../src/game/simulation/world';
import { subscribedEnemyDesigns } from '../src/game/services/workshop-library';

// Decision 173: the weekly pack is its own enemy source, apart from the subscribed tanks.
const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const ENEMY = encodeBuildCode({ enemy: true, player: false, parts: [part(1003), part(2001, 500)] });
const PLAYER = encodeBuildCode({
  enemy: false,
  player: true,
  parts: [part(1003), part(2001, 500)],
});
const sub = (id: string, over: Partial<Subscription> = {}): Subscription => ({
  id,
  version: 1,
  code: ENEMY,
  name: id,
  handle: 'ann',
  latestVersion: 1,
  seenVersion: 1,
  uses: 1,
  ...over,
});
const WEEK = '2026-12-04';
// Two tanks that came with the pack, one the player kept (no mark), one chosen, one for the player.
const HELD = [
  sub('pack-a', { pack: WEEK }),
  sub('pack-b', { pack: WEEK }),
  sub('pack-player', { pack: WEEK, code: PLAYER }),
  sub('kept', { pack: undefined }),
  sub('chosen'),
];

// Each tank gets its own build (the first part turned by `turn`): the pool counts tanks with the
// same shape and setup once (decision 179), so the fixtures must not be copies of one another.
const design = (id: string, name: string, turn: number, avatar = false) => ({
  ...STARTER,
  id,
  name,
  avatar,
  parts: STARTER.parts.map((p, i) => (i === 0 ? { ...p, rotation: p.rotation + turn } : p)),
});
const mine = design('L10000001', 'Mine', 0.1);
const followed = design('workshop:chosen', 'Chosen', 0.2);
const packA = design('workshop:pack-a', 'Pack A', 0.3);
const packAvatar = design('workshop:pack-p', 'Pack driver', 0.4, true);
const worldOf = (tanks: (typeof mine)[], choice: EnemySources, seed = 3) =>
  new World(tanks, [], seed, undefined, undefined, undefined, undefined, false, false, choice);

describe('the weekly pack source (decision 173)', () => {
  test('it is off until ticked: with the source off no pack tank is in the pool', () => {
    const off: EnemySources = { mix: 'mixed', sources: [SUBSCRIBED_SOURCE] };
    expect(communityTanks(off, [], [followed], [packA])).toEqual([followed]);
    expect(communityTanks({ mix: 'mixed', sources: [] }, [], [followed], [packA])).toEqual([]);
  });

  test('with it on the pack tanks are in the pool without avatars, and not under Subscribed', () => {
    const on: EnemySources = { mix: 'mixed', sources: [WEEKLY_PACK_SOURCE] };
    expect(communityTanks(on, [mine], [followed], [packA, packAvatar])).toEqual([packA]);
    expect(communityTanks({ ...on, mix: 'community' }, [], [], [packA])).toEqual([packA]);
    expect(communityTanks({ ...on, mix: 'builtin' }, [], [], [packA])).toEqual([]);
  });

  test('the sources are independent, and come in the order library, subscribed, pack', () => {
    const all: EnemySources = {
      mix: 'mixed',
      sources: [WEEKLY_PACK_SOURCE, SUBSCRIBED_SOURCE, LIBRARY_SOURCE],
    };
    expect(communityTanks(all, [mine], [followed], [packA])).toEqual([mine, followed, packA]);
    expect(communityTanks(all, [mine], [followed])).toEqual([mine, followed]);
  });

  test('switching it on takes a built-in choice to mixed, and off leaves the other sources', () => {
    expect(withWeeklyPack(DEFAULT_ENEMY_SOURCES, true)).toEqual({
      mix: 'mixed',
      sources: [WEEKLY_PACK_SOURCE],
    });
    const both = withWeeklyPack({ mix: 'community', sources: [SUBSCRIBED_SOURCE] }, true);
    expect(both).toEqual({ mix: 'community', sources: [SUBSCRIBED_SOURCE, WEEKLY_PACK_SOURCE] });
    expect(withWeeklyPack(both, false)).toEqual({ mix: 'community', sources: [SUBSCRIBED_SOURCE] });
    expect(withWeeklyPack({ mix: 'community', sources: [WEEKLY_PACK_SOURCE] }, false)).toEqual({
      mix: 'builtin',
      sources: [],
    });
    // The other switches leave it alone.
    expect(withSubscribed(both, false).sources).toEqual([WEEKLY_PACK_SOURCE]);
    expect(withLibrary(both, true).sources).toContain(WEEKLY_PACK_SOURCE);
  });
});

describe('which subscriptions each source takes', () => {
  test('a tank with the pack mark is the pack’s, one without it is a normal subscription', () => {
    expect(subscribedEnemyDesigns(HELD, 'pack').map((d) => d.id)).toEqual([
      'workshop:pack-a',
      'workshop:pack-b',
    ]);
    expect(subscribedEnemyDesigns(HELD, 'chosen').map((d) => d.id)).toEqual([
      'workshop:kept',
      'workshop:chosen',
    ]);
  });

  test('together they are the same tanks as before (the default scope), each in one source', () => {
    const all = subscribedEnemyDesigns(HELD).map((d) => d.id);
    expect(all).toEqual(['workshop:pack-a', 'workshop:pack-b', 'workshop:kept', 'workshop:chosen']);
    const split = [
      ...subscribedEnemyDesigns(HELD, 'pack'),
      ...subscribedEnemyDesigns(HELD, 'chosen'),
    ].map((d) => d.id);
    expect(split.sort()).toEqual([...all].sort());
  });

  test('a tank that lost its mark (kept, or a version picked) moves to Subscribed tanks', () => {
    const before = subscribedEnemyDesigns(HELD, 'pack').map((d) => d.id);
    expect(before).toContain('workshop:pack-a');
    const kept = HELD.map((held) => (held.id === 'pack-a' ? { ...held, pack: undefined } : held));
    expect(subscribedEnemyDesigns(kept, 'pack').map((d) => d.id)).toEqual(['workshop:pack-b']);
    expect(subscribedEnemyDesigns(kept, 'chosen').map((d) => d.id)).toContain('workshop:pack-a');
  });

  test('use counting keeps telling a chosen tank from a pack tank', () => {
    const tanks = [
      ...subscribedEnemyDesigns(HELD, 'chosen'),
      ...subscribedEnemyDesigns(HELD, 'pack'),
    ];
    const kinds = Object.fromEntries(usesOfDesigns(tanks, HELD).map((u) => [u.tank, u.kind]));
    expect(kinds).toEqual({ chosen: 'chosen', kept: 'chosen', 'pack-a': 'pack', 'pack-b': 'pack' });
  });
});

describe('the pool chart', () => {
  test('pack tanks count in their own bucket and total, only while the source is on', () => {
    const on: EnemySources = { mix: 'mixed', sources: [WEEKLY_PACK_SOURCE] };
    const a2 = { ...design('workshop:pack-2', 'Pack 2', 0.5), classId: 2 };
    const pool = enemyPool(on, [], [followed], [packA, a2, packAvatar]);
    expect(pool.total).toBe(ENEMIES.length + 2);
    expect(pool.tiers.reduce((n, t) => n + t.weekly, 0)).toBe(2);
    expect(pool.tiers.reduce((n, t) => n + t.subscribed, 0)).toBe(0);
    expect(pool.names.slice(0, 2)).toEqual([
      { name: 'Pack A', mine: false, weekly: true },
      { name: 'Pack 2', mine: false, weekly: true },
    ]);
    const off = enemyPool({ mix: 'mixed', sources: [SUBSCRIBED_SOURCE] }, [], [followed], [packA]);
    expect(off.tiers.reduce((n, t) => n + t.weekly, 0)).toBe(0);
    expect(off.total).toBe(ENEMIES.length + 1);
  });
});

describe('a stored choice and a restart keep the source (decision 161)', () => {
  test('the profile and the stored list keep it', () => {
    const choice: EnemySources = { mix: 'mixed', sources: [SUBSCRIBED_SOURCE, WEEKLY_PACK_SOURCE] };
    expect(validEnemySources(JSON.parse(JSON.stringify(choice)))).toEqual(choice);
    expect(validateProfile({ enemySources: choice }, 10).enemySources).toEqual(choice);
  });

  test('a run keeps the source and the pack tanks it began with through its save', () => {
    const choice: EnemySources = { mix: 'community', sources: [WEEKLY_PACK_SOURCE] };
    const tanks = communityTanks(choice, [], [followed], [packA]);
    const saved = captureCheckpoint(worldOf(tanks, choice));
    if (!saved.safe) throw new Error(saved.reason);
    expect(saved.checkpoint.enemySources.sources).toEqual([WEEKLY_PACK_SOURCE]);
    const restored = restoreCheckpoint(JSON.parse(JSON.stringify(saved.checkpoint)));
    if (!restored.ok) throw new Error(restored.reason);
    expect(restored.world.enemySources).toEqual(choice);
    expect(restored.world.localTanks.map((t) => t.id)).toEqual(['workshop:pack-a']);
  });

  test('the roster keeps its shape: the pack tanks are local tanks like the others', () => {
    const choice: EnemySources = { mix: 'mixed', sources: [WEEKLY_PACK_SOURCE] };
    const world = worldOf(communityTanks(choice, [], [], [packA]), choice);
    expect(world.roster.localTanks.map((t) => t.id)).toEqual(['workshop:pack-a']);
  });
});
