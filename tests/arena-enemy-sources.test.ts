import { describe, expect, test } from 'bun:test';
import type { Subscription } from '../src/game/core/subscriptions';
import { encodeBuildCode } from '../src/game/core/tank-code-v2';
import { ENEMIES } from '../src/game/data/catalog';
import { arenaEnemy, arenaEnemySources, heldArenaEnemies } from '../src/game/simulation/arena';
import { subscribedEnemyDesigns } from '../src/game/services/workshop-library';

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const parts = [part(1003), part(2001, 500)];
const ENEMY = encodeBuildCode({ enemy: true, player: false, parts });
const PLAYER = encodeBuildCode({ enemy: false, player: true, parts });
const BOTH = encodeBuildCode({ enemy: true, player: true, parts });
const sub = (id: string, code: string, over: Partial<Subscription> = {}): Subscription => ({
  id,
  version: 2,
  code,
  name: `Tank ${id}`,
  handle: 'ann',
  latestVersion: 2,
  seenVersion: 2,
  uses: 1,
  ...over,
});
const sourcesOf = (subscriptions: Subscription[], library = ENEMIES.slice(0, 0)) =>
  arenaEnemySources(
    library,
    subscribedEnemyDesigns(subscriptions, 'chosen'),
    subscribedEnemyDesigns(subscriptions, 'pack'),
  );
const ids = (list: { id: string }[]) => list.map((design) => design.id);

describe('the arena spawn list by role and source', () => {
  test('a subscribed tank for the enemy role is listed, one for the player alone is not', () => {
    const sources = sourcesOf([sub('e', ENEMY), sub('p', PLAYER)]);
    expect(ids(sources.subscribed)).toEqual(['workshop:e']);
    expect(sources.weekly).toEqual([]);
    expect(ids(sources.all)).toEqual(['workshop:e']);
  });

  test('a tank for both roles is offered (decision 160), as an enemy', () => {
    const [both] = sourcesOf([sub('b', BOTH)]).subscribed;
    expect(both.id).toBe('workshop:b');
    expect(both.avatar).toBe(false);
  });

  test('a tank that carries the weekly pack mark is listed under the pack, not as chosen', () => {
    const sources = sourcesOf([sub('c', ENEMY), sub('w', ENEMY, { pack: '2026-12-07' })]);
    expect(ids(sources.subscribed)).toEqual(['workshop:c']);
    expect(ids(sources.weekly)).toEqual(['workshop:w']);
    expect(ids(sources.all)).toEqual(['workshop:c', 'workshop:w']);
  });

  test('the list reads own tanks first, then the subscribed ones, then the pack', () => {
    const own = { ...ENEMIES[0], id: 'L10000001', name: 'Mine' };
    const sources = sourcesOf([sub('w', ENEMY, { pack: '2026-12-07' }), sub('c', ENEMY)], [own]);
    expect(ids(sources.all)).toEqual(['L10000001', 'workshop:c', 'workshop:w']);
    expect(ids(sources.mine)).toEqual(['L10000001']);
  });

  test('a tank the player does not hold (or no longer holds) is not listed', () => {
    const held = [sub('e', ENEMY)];
    expect(ids(sourcesOf(held).all)).toEqual(['workshop:e']);
    // Unsubscribed: it is not in the subscriptions, so it is not in the list.
    expect(sourcesOf([]).all).toEqual([]);
    // A code that cannot be read is left out.
    expect(sourcesOf([sub('x', 'ST2.AAAA')]).all).toEqual([]);
  });

  test('the version held is the one listed', () => {
    const shown = sourcesOf([sub('e', ENEMY, { version: 4, name: 'At four' })]).subscribed[0];
    expect(shown.name).toBe('At four');
    expect(shown.sourceCode).toBe(ENEMY);
  });

  test('no subscription and no pack leave the list as the library alone made it', () => {
    const own = { ...ENEMIES[0], id: 'L10000001', name: 'Mine' };
    const sources = sourcesOf([], [own]);
    expect(sources.all).toEqual([own]);
    expect(sources.subscribed).toEqual([]);
    expect(sources.weekly).toEqual([]);
  });

  test('a design is listed once, and never under a built-in id', () => {
    const own = { ...ENEMIES[0], id: 'workshop:e', name: 'Own with the same id' };
    const sources = sourcesOf([sub('e', ENEMY)], [own]);
    expect(sources.all.map((design) => design.name)).toEqual(['Own with the same id']);
    const builtin = arenaEnemySources([], [{ ...ENEMIES[0], name: 'Imposter' }], []);
    expect(builtin.all).toEqual([]);
  });

  test('a followed tank no longer held is left out of the list as it shows now', () => {
    const began = sourcesOf([
      sub('keep', ENEMY),
      sub('gone', ENEMY),
      sub('packed', ENEMY, { pack: '2026-12-07' }),
    ]);
    // Dropped meanwhile: an unsubscribe or a removal the workshop reported.
    const now = [sub('keep', ENEMY), sub('packed', ENEMY, { pack: '2026-12-07' })];
    const shown = heldArenaEnemies(
      began,
      subscribedEnemyDesigns(now, 'chosen'),
      subscribedEnemyDesigns(now, 'pack'),
    );
    expect(ids(shown.followed)).toEqual(['workshop:keep']);
    expect(ids(shown.packed)).toEqual(['workshop:packed']);
    expect(shown.mine).toEqual([]);
    // The World's own list still knows the dropped design: the panel must not offer it.
    expect(ids(began.all)).toContain('workshop:gone');
  });

  test('a pack tank the player kept shows as a chosen one, and a tank new since is not added', () => {
    const began = sourcesOf([sub('p', ENEMY, { pack: '2026-12-07' })]);
    const now = [sub('p', ENEMY), sub('fresh', ENEMY)];
    const shown = heldArenaEnemies(
      began,
      subscribedEnemyDesigns(now, 'chosen'),
      subscribedEnemyDesigns(now, 'pack'),
    );
    expect(ids(shown.followed)).toEqual(['workshop:p']);
    expect(shown.packed).toEqual([]);
  });

  test('the arena spawns what the list holds, and nothing else of the subscriptions', () => {
    const sources = sourcesOf([sub('e', ENEMY), sub('p', PLAYER)]);
    expect(arenaEnemy('workshop:e', sources.all)?.name).toBe('Tank e');
    expect(arenaEnemy('workshop:p', sources.all)).toBeUndefined();
  });
});
