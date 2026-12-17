import { describe, expect, test } from 'bun:test';
import {
  communityTanks,
  DEFAULT_ENEMY_SOURCES,
  enemySourcesOf,
  LIBRARY_SOURCE,
  SOURCE_COUNT_MAX,
  SUBSCRIBED_SOURCE,
  validEnemySources,
  withLibrary,
  withSubscribed,
  type EnemySources,
} from '../src/game/core/enemy-sources';
import { validateProfile, defaultProfile } from '../src/game/core/profile-validation';
import { STARTER } from '../src/game/data/catalog';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { World } from '../src/game/simulation/world';

const mine = { ...STARTER, id: 'L10000001', name: 'Mine', avatar: false };
const avatar = { ...STARTER, id: 'L10000002', name: 'Avatar', avatar: true };

/** A world with the given tanks and an explicit choice of sources. */
const worldOf = (tanks: (typeof mine)[], choice: EnemySources, seed = 3) =>
  new World(tanks, [], seed, undefined, undefined, undefined, undefined, false, false, choice);

describe('the stored choice', () => {
  test('anything missing or wrong falls back to built-in only', () => {
    expect(validEnemySources(undefined)).toEqual(DEFAULT_ENEMY_SOURCES);
    expect(validEnemySources('mixed')).toEqual(DEFAULT_ENEMY_SOURCES);
    expect(validEnemySources({ mix: 'everything', sources: 'library' })).toEqual(
      DEFAULT_ENEMY_SOURCES,
    );
  });
  test('a list keeps each name once, drops what is not a name, and has a limit', () => {
    expect(
      validEnemySources({ mix: 'community', sources: ['library', 'library', 7, '', 'pack:1'] }),
    ).toEqual({ mix: 'community', sources: ['library', 'pack:1'] });
    const many = Array.from({ length: SOURCE_COUNT_MAX + 5 }, (_, i) => `s${i}`);
    expect(validEnemySources({ mix: 'mixed', sources: many }).sources).toHaveLength(
      SOURCE_COUNT_MAX,
    );
  });
  test('a run without a stored choice had its tanks mixed in, if it had any', () => {
    expect(enemySourcesOf(false)).toEqual({ mix: 'builtin', sources: [] });
    expect(enemySourcesOf(true)).toEqual({ mix: 'mixed', sources: [LIBRARY_SOURCE] });
  });
  test('switching the library on makes a built-in mix mixed and off keeps the others', () => {
    expect(withLibrary(DEFAULT_ENEMY_SOURCES, true)).toEqual({
      mix: 'mixed',
      sources: [LIBRARY_SOURCE],
    });
    expect(withLibrary({ mix: 'community', sources: ['pack:1', LIBRARY_SOURCE] }, false)).toEqual({
      mix: 'community',
      sources: ['pack:1'],
    });
    expect(withLibrary({ mix: 'community', sources: [LIBRARY_SOURCE] }, false).mix).toBe('builtin');
    // A mix that takes community tanks has none to take once the last source is off.
    expect(withLibrary({ mix: 'mixed', sources: [LIBRARY_SOURCE] }, false)).toEqual({
      mix: 'builtin',
      sources: [],
    });
  });
  test('switching the library on at the size limit still keeps it, so the stored list holds it', () => {
    const full = Array.from({ length: SOURCE_COUNT_MAX }, (_, i) => `s${i}`);
    const on = withLibrary({ mix: 'mixed', sources: full }, true);
    expect(on.sources).toHaveLength(SOURCE_COUNT_MAX);
    expect(validEnemySources(on).sources).toContain(LIBRARY_SOURCE);
  });
});

describe('the community pool', () => {
  test('is the library without avatars, unless the mix is built-in only or it is off', () => {
    const library = [mine, avatar];
    const on: EnemySources = { mix: 'mixed', sources: [LIBRARY_SOURCE] };
    expect(communityTanks(on, library)).toEqual([mine]);
    expect(communityTanks({ ...on, mix: 'community' }, library)).toEqual([mine]);
    expect(communityTanks({ ...on, mix: 'builtin' }, library)).toEqual([]);
    expect(communityTanks({ mix: 'mixed', sources: [] }, library)).toEqual([]);
  });
});

describe('subscribed tanks as enemies (decision 151)', () => {
  // A build of its own, so none of these is the same tank as `mine` (decision 179).
  const other = { ...STARTER, parts: STARTER.parts.slice(0, 1), sourceCode: undefined };
  const followed = { ...other, id: 'workshop:abc', name: 'Followed', avatar: false };
  const followedAvatar = { ...other, id: 'workshop:def', name: 'Mine to drive', avatar: true };
  const subscribed = [followed, followedAvatar];

  test('they are in the pool only when their own source is on', () => {
    const off: EnemySources = { mix: 'mixed', sources: [LIBRARY_SOURCE] };
    expect(communityTanks(off, [mine], subscribed)).toEqual([mine]);
    expect(communityTanks({ mix: 'mixed', sources: [] }, [mine], subscribed)).toEqual([]);
    const on: EnemySources = { mix: 'mixed', sources: [SUBSCRIBED_SOURCE] };
    // The player-role tank is the player's to drive, never an enemy.
    expect(communityTanks(on, [mine], subscribed)).toEqual([followed]);
    expect(communityTanks({ ...on, mix: 'community' }, [], subscribed)).toEqual([followed]);
    expect(communityTanks({ ...on, mix: 'builtin' }, [], subscribed)).toEqual([]);
  });
  test('with both sources on the library comes first, and nothing passed means none', () => {
    const both: EnemySources = { mix: 'mixed', sources: [LIBRARY_SOURCE, SUBSCRIBED_SOURCE] };
    expect(communityTanks(both, [mine], subscribed)).toEqual([mine, followed]);
    expect(communityTanks(both, [mine])).toEqual([mine]);
  });
  test('the same build in the library and subscribed is in the pool once, the library copy kept (decision 179)', () => {
    const both: EnemySources = { mix: 'mixed', sources: [LIBRARY_SOURCE, SUBSCRIBED_SOURCE] };
    const copy = { ...mine, id: 'workshop:same', name: 'Mine' };
    expect(communityTanks(both, [mine], [copy])).toEqual([mine]);
    expect(communityTanks({ ...both, sources: [SUBSCRIBED_SOURCE] }, [mine], [copy, copy])).toEqual(
      [copy],
    );
  });
  test('switching them on takes a built-in choice to mixed, and off leaves the other sources', () => {
    expect(withSubscribed(DEFAULT_ENEMY_SOURCES, true)).toEqual({
      mix: 'mixed',
      sources: [SUBSCRIBED_SOURCE],
    });
    const both = withSubscribed({ mix: 'community', sources: [LIBRARY_SOURCE] }, true);
    expect(both).toEqual({ mix: 'community', sources: [LIBRARY_SOURCE, SUBSCRIBED_SOURCE] });
    expect(withSubscribed(both, false)).toEqual({ mix: 'community', sources: [LIBRARY_SOURCE] });
    expect(withSubscribed({ mix: 'community', sources: [SUBSCRIBED_SOURCE] }, false)).toEqual({
      mix: 'builtin',
      sources: [],
    });
    // The library switch leaves them alone.
    expect(withLibrary(both, false).sources).toEqual([SUBSCRIBED_SOURCE]);
  });
  test('a stored choice keeps the source', () => {
    const choice: EnemySources = { mix: 'mixed', sources: [SUBSCRIBED_SOURCE] };
    expect(validEnemySources(JSON.parse(JSON.stringify(choice)))).toEqual(choice);
  });
  test('a run keeps the designs it began with: its save has them at that version, whatever is picked later', () => {
    const choice: EnemySources = { mix: 'community', sources: [SUBSCRIBED_SOURCE] };
    const tanks = communityTanks(choice, [], subscribed);
    const saved = captureCheckpoint(worldOf(tanks, choice));
    if (!saved.safe) throw new Error(saved.reason);
    // A later pick changes the subscription, never the run's copy.
    const picked = { ...followed, name: 'Followed v2', life: followed.life + 1 };
    expect(communityTanks(choice, [], [picked])[0].name).toBe('Followed v2');
    const restored = restoreCheckpoint(JSON.parse(JSON.stringify(saved.checkpoint)));
    if (!restored.ok) throw new Error(restored.reason);
    expect(restored.world.roster.localTanks.map((t) => t.name)).toEqual(['Followed']);
    expect(restored.world.localTanks.map((t) => t.id)).toEqual(['workshop:abc']);
  });
  test('the arena can pick a subscribed enemy (the world holds it)', () => {
    const choice: EnemySources = { mix: 'mixed', sources: [SUBSCRIBED_SOURCE] };
    const world = worldOf(communityTanks(choice, [], subscribed), choice);
    expect(world.localTanks.map((t) => t.id)).toEqual(['workshop:abc']);
  });
});

describe('the profile keeps the choice', () => {
  test('a new or older profile starts with built-in only', () => {
    expect(defaultProfile().enemySources).toEqual(DEFAULT_ENEMY_SOURCES);
    expect(validateProfile({}, 7).enemySources).toEqual(DEFAULT_ENEMY_SOURCES);
  });
  test('a stored choice is read back, and a damaged one is replaced', () => {
    const choice: EnemySources = { mix: 'community', sources: [LIBRARY_SOURCE] };
    expect(validateProfile({ enemySources: choice }, 7).enemySources).toEqual(choice);
    expect(validateProfile({ enemySources: { mix: 4 } }, 7).enemySources).toEqual(
      DEFAULT_ENEMY_SOURCES,
    );
  });
});

describe('a run fixes its choice', () => {
  test('without one it is what the run had before sources existed', () => {
    expect(new World([], [], 3).enemySources).toEqual({ mix: 'builtin', sources: [] });
    expect(new World([mine], [], 3).enemySources).toEqual({
      mix: 'mixed',
      sources: [LIBRARY_SOURCE],
    });
  });
  test('a run with no source switched on has no pool, whatever tanks it was given', () => {
    expect(worldOf([mine], { mix: 'community', sources: [] }).roster.localTanks).toEqual([]);
    expect(worldOf([mine], { mix: 'mixed', sources: [] }).roster.localTanks).toEqual([]);
  });
  test('a built-in mix leaves the tanks out of the roster', () => {
    const world = worldOf([mine], { mix: 'builtin', sources: [] });
    expect(world.roster.localTanks).toEqual([]);
  });
  test('the world keeps its own copy of the choice', () => {
    const choice = { mix: 'community' as const, sources: [LIBRARY_SOURCE] };
    const world = worldOf([mine], choice);
    choice.sources.push('pack:1');
    expect(world.enemySources.sources).toEqual([LIBRARY_SOURCE]);
  });
  test('its save stores the choice and a restore uses it, community only included', () => {
    const choice = { mix: 'community' as const, sources: [LIBRARY_SOURCE] };
    const saved = captureCheckpoint(worldOf([mine], choice));
    if (!saved.safe) throw new Error(saved.reason);
    expect(saved.checkpoint.enemySources.mix).toBe('community');
    expect(saved.checkpoint.enemySources.sources).toEqual([LIBRARY_SOURCE]);
    const restored = restoreCheckpoint(JSON.parse(JSON.stringify(saved.checkpoint)));
    if (!restored.ok) throw new Error(restored.reason);
    expect(restored.world.enemySources).toEqual(choice);
    expect(restored.world.roster.localTanks.map((t) => t.id)).toEqual([mine.id]);
  });
  test('a save from before sources existed reads as the mix it had', () => {
    for (const [tanks, mix] of [
      [[mine], 'mixed'],
      [[], 'builtin'],
    ] as const) {
      const saved = captureCheckpoint(new World([...tanks], [], 3));
      if (!saved.safe) throw new Error(saved.reason);
      const old = JSON.parse(JSON.stringify(saved.checkpoint));
      delete old.enemySources.mix;
      delete old.enemySources.sources;
      const restored = restoreCheckpoint(old);
      if (!restored.ok) throw new Error(restored.reason);
      expect(restored.world.enemySources.mix).toBe(mix);
    }
  });
  test('a save with a mix that is not one is refused', () => {
    const saved = captureCheckpoint(new World([], [], 3));
    if (!saved.safe) throw new Error(saved.reason);
    const bad = JSON.parse(JSON.stringify(saved.checkpoint));
    bad.enemySources.mix = 'everything';
    expect(restoreCheckpoint(bad)).toEqual({ ok: false, reason: 'malformed' });
  });
  test('built-in waves are the same with or without saved tanks', () => {
    const roster = (tanks: (typeof mine)[]) =>
      JSON.stringify(
        [...worldOf(tanks, { mix: 'builtin', sources: [] }, 9).roster.units].map(([key, list]) => [
          key,
          list.map((t) => t.id),
        ]),
      );
    expect(roster([mine])).toBe(roster([]));
  });
});
