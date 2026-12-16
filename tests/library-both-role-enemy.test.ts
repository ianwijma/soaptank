import { describe, expect, test } from 'bun:test';
import { enemyPool } from '../src/game/core/enemy-pool';
import { communityTanks, LIBRARY_SOURCE, type EnemySources } from '../src/game/core/enemy-sources';
import { libraryEnemies, libraryEnemyForm } from '../src/game/core/library-enemy';
import { defaultProfile } from '../src/game/core/profile-validation';
import type { TankDesign } from '../src/game/core/types';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import { saveCreatedTank } from '../src/game/services/profile';
import { withRoles } from '../src/game/services/tank-code-build';
import { tankStats } from '../src/game/simulation/tank-stats';
import { arenaEnemy, arenaEnemySources, arenaLibraryEnemies } from '../src/game/simulation/arena';
import { World } from '../src/game/simulation/world';

// Decision 183 (maintainer, 2026-12-09): a library tank with both role boxes ticked is an upgrade
// choice and also fights as an enemy, as a subscribed tank for both roles does (decision 160).
// Both boxes are the default for every new tank (decision 169), so this is the common case.

// Each id gets a build of its own: tanks of one build are one tank in a pool (decision 179).
const base = (id: string): TankDesign => ({
  ...STARTER,
  id,
  name: id,
  parts: STARTER.parts.map((part, i) =>
    i === 0 ? { ...part, x: part.x + Number(id.replace(/\D/g, '')) * 3 } : part,
  ),
});
const bothRoles = (id: string) => withRoles(base(id), { enemy: true, player: true });
const playerOnly = (id: string) => withRoles(base(id), { enemy: false, player: true });
const enemyOnly = (id: string) => withRoles(base(id), { enemy: true, player: false });
const ids = (list: readonly { id: string }[]) => list.map((design) => design.id);
const on: EnemySources = { mix: 'mixed', sources: [LIBRARY_SOURCE] };

describe('a library tank with both role boxes is an enemy too (decision 183)', () => {
  test('the enemy form of a both-role tank has the enemy role and keeps the tank', () => {
    const both = bothRoles('L1');
    expect(both.avatar).toBe(true);
    const form = libraryEnemyForm(both)!;
    expect(form.avatar).toBe(false);
    expect([form.id, form.name, form.parts]).toEqual([both.id, both.name, both.parts]);
    // The tank itself stays the player's: the form is a copy, never a change to the library.
    expect(both.avatar).toBe(true);
  });

  test('the enemy form has the stats of the enemy role', () => {
    const both = bothRoles('L1');
    const enemy = tankStats({ parts: both.parts, role: 'enemy' });
    const form = libraryEnemyForm(both)!;
    expect([form.classId, form.life, form.reward, form.speed]).toEqual([
      enemy.tier,
      enemy.health,
      enemy.reward,
      enemy.speed,
    ]);
  });

  test('an enemy-role tank is itself, a player-only tank is no enemy', () => {
    const enemy = enemyOnly('L2');
    expect(libraryEnemyForm(enemy)).toBe(enemy);
    expect(libraryEnemyForm(playerOnly('L3'))).toBeNull();
    // A tank with no code holds one role, as before.
    expect(libraryEnemyForm({ ...STARTER, id: 'L4' })).toBeNull();
    expect(libraryEnemyForm({ ...ENEMIES[0], id: 'L5' })).toEqual({ ...ENEMIES[0], id: 'L5' });
  });

  test('a both-role code that no longer describes the tank no longer counts', () => {
    const both = bothRoles('L1');
    const edited = {
      ...both,
      parts: both.parts.map((part, at) => (at === 0 ? { ...part, x: part.x + 5 } : part)),
    };
    expect(libraryEnemyForm(edited)).toBeNull();
  });

  test('the library list holds each fighting tank once, in library order', () => {
    const library = [playerOnly('L1'), bothRoles('L2'), enemyOnly('L3')];
    expect(ids(libraryEnemies(library))).toEqual(['L2', 'L3']);
    expect(libraryEnemies(library).map((design) => design.avatar)).toEqual([false, false]);
  });

  test('the run pool takes it, while the library source is on (it counted for none before)', () => {
    const library = [playerOnly('L1'), bothRoles('L2'), enemyOnly('L3')];
    expect(ids(communityTanks(on, library))).toEqual(['L2', 'L3']);
    expect(communityTanks({ mix: 'builtin', sources: [LIBRARY_SOURCE] }, library)).toEqual([]);
    expect(communityTanks({ mix: 'mixed', sources: [] }, library)).toEqual([]);
  });

  test('the sources count includes it', () => {
    const library = [playerOnly('L1'), bothRoles('L2'), enemyOnly('L3')];
    const pool = enemyPool({ mix: 'community', sources: [LIBRARY_SOURCE] }, library);
    expect(pool.total).toBe(2);
    expect(pool.names.map((entry) => entry.name)).toEqual(['L2', 'L3']);
  });

  test('the arena lists it and spawns it, never a player-only tank', () => {
    const library = [playerOnly('L1'), bothRoles('L2'), enemyOnly('L3')];
    expect(ids(arenaLibraryEnemies(library))).toEqual(['L2', 'L3']);
    expect(ids(arenaEnemySources(library).mine)).toEqual(['L2', 'L3']);
    expect(arenaEnemy('L2', library)?.avatar).toBe(false);
    expect(arenaEnemy('L1', library)).toBeUndefined();

    const sources = arenaEnemySources(library);
    const world = new World(
      sources.all,
      [STARTER],
      5,
      undefined,
      undefined,
      library.filter((tank) => tank.avatar),
      undefined,
      false,
      true,
    );
    const at = { x: 150, y: -40 };
    expect(world.command({ type: 'arena-spawn-enemy', id: 'L2', at })).toBe(true);
    expect(world.field.enemies.map((enemy) => [enemy.design.id, enemy.side])).toEqual([
      ['L2', 'enemy'],
    ]);
    expect(world.command({ type: 'arena-spawn-enemy', id: 'L1', at })).toBe(false);
    // It is also still an upgrade choice: the player's list keeps its own, player-role form.
    expect(world.avatarLibrary.map((design) => [design.id, design.avatar])).toEqual([
      ['L1', true],
      ['L2', true],
    ]);
  });

  test('a run takes it into its waves', () => {
    const library = [bothRoles('L2')];
    const choice: EnemySources = { mix: 'community', sources: [LIBRARY_SOURCE] };
    const world = new World(
      communityTanks(choice, library),
      [],
      3,
      undefined,
      undefined,
      library,
      undefined,
      false,
      false,
      choice,
    );
    expect(ids(world.localTanks)).toEqual(['L2']);
    expect(world.localTanks[0].avatar).toBe(false);
    expect(ids(world.avatarLibrary)).toEqual(['L2']);
  });

  test('a new tank saved with the defaults (both boxes) is an enemy and an upgrade choice', () => {
    const saved = saveCreatedTank(defaultProfile(), bothRoles('new'));
    expect(saved.tank.avatar).toBe(true);
    expect(ids(libraryEnemies(saved.profile.tanks))).toEqual([saved.tank.id]);
    expect(ids(saved.profile.tanks.filter((tank) => tank.avatar))).toEqual([saved.tank.id]);
  });
});
