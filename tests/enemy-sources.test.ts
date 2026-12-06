import { describe, expect, test } from 'bun:test';
import {
  communityTanks,
  DEFAULT_ENEMY_SOURCES,
  enemySourcesOf,
  LIBRARY_SOURCE,
  SOURCE_COUNT_MAX,
  validEnemySources,
  withLibrary,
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
