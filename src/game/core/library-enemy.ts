import { normalizeDesign } from '../simulation/design-stats';
import { rolesOf } from './published';
import type { TankDesign } from './types';

/**
 * A library tank as an enemy (decision 183, 2026-12-09): the tank itself when it is an enemy-role
 * tank, its enemy form when both role boxes are ticked, and none for a tank that is the player's
 * alone. A design holds one role (`avatar`); a tank saved with both boxes is a player tank whose
 * code carries both marks (`rolesOf` reads them), so it stays an upgrade choice and also fights, as
 * a subscribed tank for both roles does (decision 160, `subscribedEnemyDesigns`). The enemy form
 * has its stats calculated for the enemy role and keeps the tank's id, so the one tank can be
 * driven and fought; a player who upgrades to it may meet it, which the maintainer accepts.
 */
export function libraryEnemyForm(tank: TankDesign): TankDesign | null {
  if (!tank.avatar) return tank;
  return rolesOf(tank) === 'both' ? normalizeDesign({ ...tank, avatar: false }) : null;
}

/** The library's tanks that fight as enemies, in library order, each in its enemy form. */
export function libraryEnemies(library: readonly TankDesign[]): TankDesign[] {
  return library.flatMap((tank) => libraryEnemyForm(tank) ?? []);
}
