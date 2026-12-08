import { describe, expect, test } from 'bun:test';
import {
  carryWeeklyPack,
  communityTanks,
  LIBRARY_SOURCE,
  SUBSCRIBED_SOURCE,
  validEnemySources,
  WEEKLY_PACK_SOURCE,
  withWeeklyPack,
  type EnemySources,
} from '../src/game/core/enemy-sources';
import { PROFILE_VERSION, upgradeProfile } from '../src/game/core/profile-upgrade';
import { validateProfile } from '../src/game/core/profile-validation';
import { STARTER } from '../src/game/data/catalog';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { World } from '../src/game/simulation/world';

// Decision 176: once, on the first start after the update, a profile or save that had "Subscribed
// tanks" ticked also gets "Weekly pack" ticked, so the fights of existing players do not change.
// It happens one time only; one without "Subscribed tanks" stays as it is.
const stored = (enemySources?: unknown, version = 10) => ({
  version,
  name: 'Ada',
  ...(enemySources === undefined ? {} : { enemySources }),
});
const upgraded = (record: unknown) => {
  const result = upgradeProfile(record);
  if (!result.ok) throw new Error(result.reason);
  return result.value;
};

describe('the profile’s one-time carry-over (a)', () => {
  test('a profile that had the subscribed tanks ticked gets the weekly pack ticked too', () => {
    const value = upgraded(stored({ mix: 'mixed', sources: ['subscribed'] }));
    expect(value.version).toBe(PROFILE_VERSION);
    expect(value.enemySources).toEqual({ mix: 'mixed', sources: ['subscribed', 'weekly-pack'] });
    // Through the whole loader the choice is read back with both on.
    expect(validateProfile(value, PROFILE_VERSION).enemySources).toEqual({
      mix: 'mixed',
      sources: [SUBSCRIBED_SOURCE, WEEKLY_PACK_SOURCE],
    });
  });

  test('the other sources and the mix stay, the pack is added last', () => {
    const value = upgraded(stored({ mix: 'community', sources: ['library', 'subscribed'] }));
    expect(value.enemySources).toEqual({
      mix: 'community',
      sources: ['library', 'subscribed', 'weekly-pack'],
    });
  });

  test('a profile of any older version gets it, once, at the end of its chain', () => {
    const value = upgraded({ version: 9, enemySources: { mix: 'mixed', sources: ['subscribed'] } });
    expect((value.enemySources as EnemySources).sources).toEqual(['subscribed', 'weekly-pack']);
  });

  test('the input is not changed', () => {
    const record = stored({ mix: 'mixed', sources: ['subscribed'] });
    const frozen = structuredClone(record);
    upgraded(record);
    expect(record).toEqual(frozen);
  });
});

describe('a profile without the subscribed tanks stays as it is (b)', () => {
  test('no source, the library alone, or other sources get no weekly pack', () => {
    for (const choice of [
      { mix: 'builtin', sources: [] },
      { mix: 'mixed', sources: ['library'] },
      { mix: 'mixed', sources: ['library', 'pack:1'] },
    ])
      expect(upgraded(stored(choice)).enemySources).toEqual(choice);
  });

  test('a profile with no choice stored gets none written', () => {
    expect('enemySources' in upgraded(stored())).toBe(false);
    expect(upgraded(stored(null)).enemySources).toBeNull();
    expect(upgraded(stored('mixed')).enemySources).toBe('mixed');
    expect(upgraded(stored({ mix: 'mixed', sources: 'subscribed' })).enemySources).toEqual({
      mix: 'mixed',
      sources: 'subscribed',
    });
  });

  test('a profile that has the weekly pack ticked already keeps one entry of it', () => {
    const both = { mix: 'mixed', sources: ['subscribed', 'weekly-pack'] };
    expect(upgraded(stored(both)).enemySources).toEqual(both);
    const pack = { mix: 'mixed', sources: ['weekly-pack'] };
    expect(upgraded(stored(pack)).enemySources).toEqual(pack);
  });
});

describe('it does not run a second time (c)', () => {
  test('a player who unticks the weekly pack keeps it unticked after the next start', () => {
    const first = upgraded(stored({ mix: 'mixed', sources: ['subscribed'] }));
    // The player unticks "Weekly pack" on the screen; the game stores the profile as version 11.
    const choice = withWeeklyPack(validateProfile(first, PROFILE_VERSION).enemySources, false);
    expect(choice).toEqual({ mix: 'mixed', sources: ['subscribed'] });
    const saved = { ...first, enemySources: choice };
    // The next start finds a profile of the current version: no step runs.
    const again = upgraded(saved);
    expect(again.enemySources).toEqual({ mix: 'mixed', sources: ['subscribed'] });
    expect(again).toEqual(saved);
    // Nor does a later start, or the same stored record read twice.
    expect(upgraded(again)).toEqual(again);
  });

  test('a new profile, or one written after the update, never gets it', () => {
    const fresh = { ...stored({ mix: 'mixed', sources: ['subscribed'] }, PROFILE_VERSION) };
    expect(upgraded(fresh)).toEqual(fresh);
  });
});

describe('a saved run in progress keeps its pack enemies (d)', () => {
  const pack = { ...STARTER, id: 'workshop:pack-a', name: 'Pack A', avatar: false };
  const chosen = { ...STARTER, id: 'workshop:chosen', name: 'Chosen', avatar: false };
  const worldOf = (tanks: (typeof pack)[], choice: EnemySources) =>
    new World(tanks, [], 3, undefined, undefined, undefined, undefined, false, false, choice);

  test('a run saved with the subscribed tanks on restores with the tanks it began with', () => {
    // Begun before the update: the pack tanks were in the subscribed source.
    const old: EnemySources = { mix: 'community', sources: [SUBSCRIBED_SOURCE] };
    const saved = captureCheckpoint(worldOf(communityTanks(old, [], [chosen, pack]), old));
    if (!saved.safe) throw new Error(saved.reason);
    const restored = restoreCheckpoint(JSON.parse(JSON.stringify(saved.checkpoint)));
    if (!restored.ok) throw new Error(restored.reason);
    expect(restored.world.localTanks.map((t) => t.id)).toEqual([chosen.id, pack.id]);
    expect(restored.world.roster.localTanks.map((t) => t.id)).toEqual([chosen.id, pack.id]);
    expect(restored.world.enemySources).toEqual(old);
  });

  test('a restart of such a run draws the same tanks: both sources on give chosen and pack tanks', () => {
    const old: EnemySources = { mix: 'mixed', sources: [LIBRARY_SOURCE, SUBSCRIBED_SOURCE] };
    const carried = carryWeeklyPack(old);
    expect(carried).toEqual({
      mix: 'mixed',
      sources: [LIBRARY_SOURCE, SUBSCRIBED_SOURCE, WEEKLY_PACK_SOURCE],
    });
    // The subscribed tanks split in two lists (decision 173); with both sources on the pool is what
    // the one list gave before.
    expect(communityTanks(carried, [], [chosen], [pack]).map((t) => t.id)).toEqual([
      chosen.id,
      pack.id,
    ]);
    expect(communityTanks(old, [], [chosen], [pack]).map((t) => t.id)).toEqual([chosen.id]);
  });

  test('carrying over is for the subscribed source alone, and once per list', () => {
    expect(carryWeeklyPack({ mix: 'mixed', sources: ['library'] })).toEqual({
      mix: 'mixed',
      sources: ['library'],
    });
    const both: EnemySources = { mix: 'mixed', sources: ['subscribed', 'weekly-pack'] };
    expect(carryWeeklyPack(both)).toBe(both);
    expect(carryWeeklyPack(carryWeeklyPack({ mix: 'mixed', sources: ['subscribed'] }))).toEqual(
      both,
    );
    // The stored list keeps its limit, with room kept for the pack.
    const full = validEnemySources({
      mix: 'mixed',
      sources: ['subscribed', ...Array.from({ length: 300 }, (_, i) => `s${i}`)],
    });
    expect(carryWeeklyPack(full).sources).toHaveLength(full.sources.length);
    expect(carryWeeklyPack(full).sources.at(-1)).toBe(WEEKLY_PACK_SOURCE);
  });
});
