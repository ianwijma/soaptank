import { expect, test } from 'bun:test';
import { enemyPool } from '../src/game/core/enemy-pool';
import {
  LIBRARY_SOURCE,
  SUBSCRIBED_SOURCE,
  type EnemySources,
} from '../src/game/core/enemy-sources';
import { TIER_COUNT } from '../src/game/core/tiers';
import { ENEMIES, STARTER } from '../src/game/data/catalog';

// Each id gets a build of its own: tanks of one build are one tank in a pool (decision 179).
const tank = (id: string, classId: number, avatar = false) => ({
  ...STARTER,
  parts: STARTER.parts.map((part, i) =>
    i === 0 ? { ...part, x: part.x + [...id].reduce((n, c) => n + c.charCodeAt(0), 0) } : part,
  ),
  id,
  name: id,
  classId,
  avatar,
});
const library = [tank('mine-1', 1), tank('mine-2', 3), tank('mine-3', 3), tank('avatar', 2, true)];
const sum = (tiers: { builtin: number; mine: number }[], key: 'builtin' | 'mine') =>
  tiers.reduce((n, t) => n + t[key], 0);
const builtinOnly: EnemySources = { mix: 'builtin', sources: [] };
const on = (mix: EnemySources['mix']): EnemySources => ({ mix, sources: [LIBRARY_SOURCE] });

test('built-in only counts the built-in tanks by tier and none of the library', () => {
  const pool = enemyPool(on('builtin'), library);
  expect(pool.total).toBe(ENEMIES.length);
  expect(pool.tiers).toHaveLength(TIER_COUNT);
  expect(pool.tiers.map((t) => t.tier)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(sum(pool.tiers, 'mine')).toBe(0);
  for (const { tier, builtin } of pool.tiers)
    expect(builtin).toBe(ENEMIES.filter((t) => t.classId === tier).length);
  expect(pool.names.every((n) => !n.mine)).toBe(true);
});

test('mixed adds the library without its avatars, each in its own tier, its own tanks first', () => {
  const pool = enemyPool(on('mixed'), library);
  expect(pool.total).toBe(ENEMIES.length + 3);
  expect(pool.tiers.map((t) => t.mine)).toEqual([1, 0, 2, 0, 0, 0, 0, 0]);
  expect(pool.names.slice(0, 3)).toEqual([
    { name: 'mine-1', mine: true },
    { name: 'mine-2', mine: true },
    { name: 'mine-3', mine: true },
  ]);
  expect(pool.names).toHaveLength(pool.total);
});

test('community only has no built-in tanks, and with no source it is empty', () => {
  const pool = enemyPool(on('community'), library);
  expect(pool.total).toBe(3);
  expect(sum(pool.tiers, 'builtin')).toBe(0);
  expect(enemyPool({ mix: 'community', sources: [] }, library).total).toBe(0);
});

test('subscribed enemy tanks count in their own bucket, only while their source is on', () => {
  const followed = [tank('sub-1', 2), tank('sub-2', 2), tank('sub-avatar', 4, true)];
  const choice: EnemySources = { mix: 'mixed', sources: [SUBSCRIBED_SOURCE] };
  const pool = enemyPool(choice, library, followed);
  expect(pool.total).toBe(ENEMIES.length + 2);
  expect(pool.tiers.map((t) => t.subscribed)).toEqual([0, 2, 0, 0, 0, 0, 0, 0]);
  expect(sum(pool.tiers, 'mine')).toBe(0);
  expect(pool.names.slice(0, 2)).toEqual([
    { name: 'sub-1', mine: false, subscribed: true },
    { name: 'sub-2', mine: false, subscribed: true },
  ]);
  // Off until ticked: with the source left out they are not in the pool.
  expect(enemyPool({ mix: 'mixed', sources: [LIBRARY_SOURCE] }, library, followed).total).toBe(
    ENEMIES.length + 3,
  );
  expect(enemyPool({ mix: 'builtin', sources: [SUBSCRIBED_SOURCE] }, library, followed).total).toBe(
    ENEMIES.length,
  );
});

test('the library counts only while its source is on', () => {
  expect(enemyPool({ mix: 'mixed', sources: [] }, library).total).toBe(ENEMIES.length);
  expect(enemyPool(builtinOnly, library).total).toBe(ENEMIES.length);
});
