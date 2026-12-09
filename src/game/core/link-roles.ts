import { rolesOf } from './published';
import type { TankDesign } from './types';

/**
 * The two places the arena's address names a tank (plan, section 4, "Which tank"): `tank=`, the
 * tank to drive, and `enemy=`, the opponent to fight.
 */
export type LinkSlot = 'tank' | 'enemy';

/**
 * Whether a link names the tank in the wrong role (decision 188, maintainer, 2026-12-09): a tank
 * for the enemy role alone named to drive, or a tank for the player alone named as the opponent.
 * A tank marked for both can be named in either place. The roles are the marks of the tank's code
 * while the code is still the tank's own (`rolesOf`), else its one role.
 */
export function wrongRoleFor(slot: LinkSlot, design: TankDesign): boolean {
  const roles = rolesOf(design) ?? (design.avatar ? 'player' : 'enemy');
  return slot === 'tank' ? roles === 'enemy' : roles === 'player';
}

/**
 * What the arena says when `enemy=` names a tank for the player alone; it opens without the tank,
 * as it does for a removed one. (The words for a `tank=` that names an enemy tank are the ones a
 * library tank already had.)
 */
export const LINK_NOT_AN_ENEMY =
  'This tank is a player tank and cannot be fought. The arena opens without it.';
