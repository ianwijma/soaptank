import { describe, expect, test } from 'bun:test';
import { LINK_NOT_AN_ENEMY, builtinOpponent, wrongRoleFor } from '../src/game/core/link-roles';
import { decodeBuildCode, encodeBuildCode } from '../src/game/core/tank-code-v2';
import type { TankDesign } from '../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES, STARTER } from '../src/game/data/catalog';
import { designFromBuild, withRoles } from '../src/game/services/tank-code-build';

// Decision 188 (maintainer, 2026-12-09): a link that names a tank in the wrong role is refused with
// a short message, and the arena opens without that tank. `tank=` is the tank to drive, `enemy=`
// the opponent. A tank marked for both can be named in either place.

const part = (type: number, x = 0) => ({ type, x, y: 0, rotation: 0, scale: 10000, twin: -1 });
const parts = [part(1003), part(2001, 500)];
/** The design a workshop tank with these marks is: made from its code, as a subscription's is. */
const named = (enemy: boolean, player: boolean): TankDesign => {
  const code = encodeBuildCode({ enemy, player, parts });
  return designFromBuild(decodeBuildCode(code), code);
};

describe('a link that names a tank in the wrong role (decision 188)', () => {
  test('a tank for the player alone is wrong as the opponent and right to drive', () => {
    const player = named(false, true);
    expect(wrongRoleFor('enemy', player)).toBe(true);
    expect(wrongRoleFor('tank', player)).toBe(false);
  });

  test('a tank for the enemy role alone is wrong to drive and right as the opponent', () => {
    const enemy = named(true, false);
    expect(wrongRoleFor('tank', enemy)).toBe(true);
    expect(wrongRoleFor('enemy', enemy)).toBe(false);
  });

  test('a tank marked for both is right in either place', () => {
    const both = named(true, true);
    expect(both.avatar).toBe(true);
    expect(wrongRoleFor('tank', both)).toBe(false);
    expect(wrongRoleFor('enemy', both)).toBe(false);
  });

  test('the player’s own tanks read the same: by the marks of their code, else their one role', () => {
    const own = { ...STARTER, id: 'L1', name: 'Own' };
    const both = withRoles(own, { enemy: true, player: true });
    expect([wrongRoleFor('tank', both), wrongRoleFor('enemy', both)]).toEqual([false, false]);
    const asEnemy = withRoles(own, { enemy: true, player: false });
    expect([wrongRoleFor('tank', asEnemy), wrongRoleFor('enemy', asEnemy)]).toEqual([true, false]);
    // No code: a player-role tank is the player's, an enemy-role one the enemy's.
    expect([wrongRoleFor('tank', own), wrongRoleFor('enemy', own)]).toEqual([false, true]);
    const foe = { ...own, avatar: false };
    expect([wrongRoleFor('tank', foe), wrongRoleFor('enemy', foe)]).toEqual([true, false]);
  });

  test('the words for a player tank named as the opponent say it and where the arena opens', () => {
    expect(LINK_NOT_AN_ENEMY).toContain('player tank');
    expect(LINK_NOT_AN_ENEMY).toContain('The arena opens without it.');
  });
});

describe('a built-in tank named as the opponent (decisions 187, 188 and 196)', () => {
  test('every built-in enemy tank is a ready opponent, and it is usable as one', () => {
    expect(ENEMIES.length).toBeGreaterThan(0);
    for (const design of ENEMIES) {
      const found = builtinOpponent(design.id);
      expect(found.status).toBe('ready');
      if (found.status === 'ready') {
        expect(found.design).toBe(design);
        expect(wrongRoleFor('enemy', found.design)).toBe(false);
      }
    }
  });

  test('every built-in player tank is in the wrong role as an opponent', () => {
    expect(AVATARS.length).toBeGreaterThan(0);
    for (const design of AVATARS) expect(builtinOpponent(design.id)).toEqual({ status: 'wrong' });
  });

  test('a boss, the starter or an id that does not exist is no opponent', () => {
    for (const id of [...BOSSES.map((design) => design.id), 'nothing-here'])
      if (!ENEMIES.some((design) => design.id === id))
        expect(builtinOpponent(id)).toEqual({ status: 'unknown' });
  });
});
