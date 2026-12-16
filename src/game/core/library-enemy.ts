import { normalizeDesign } from '../simulation/design-stats';
import { rolesOf } from './published';
import type { Subscription } from './subscriptions';
import { decodeBuildCode } from './tank-code-v2';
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
  return libraryEnemyVerdict(tank).design;
}

/** Why a tank does not fight as an enemy (feedback reports explain it; no rule reads this). */
export type ExclusionReason =
  | 'source-off'
  | 'mix-builtin'
  | 'avatar-only'
  | 'not-enemy-code'
  | 'undecodable'
  | 'not-in-scope'
  /** Feedback only: in today's library, but not in the pool the continued run was built with. */
  | 'added-since';

/**
 * `libraryEnemyForm` with its reason: `yes` is the tank itself, `enemy-form` the enemy form of a
 * tank for both roles, and none (`avatar-only`) a tank that is the player's alone.
 */
export function libraryEnemyVerdict(
  tank: TankDesign,
):
  | { design: TankDesign; form: 'yes' | 'enemy-form'; reason?: undefined }
  | { design: null; form?: undefined; reason: 'avatar-only' } {
  if (!tank.avatar) return { design: tank, form: 'yes' };
  return rolesOf(tank) === 'both'
    ? { design: normalizeDesign({ ...tank, avatar: false }), form: 'enemy-form' }
    : { design: null, reason: 'avatar-only' };
}

/**
 * Whether a subscription's code marks an enemy tank, as `subscribedEnemyDesigns` reads it. `scope`
 * is that function's: `chosen` leaves out the pack's subscriptions, `pack` the others. Only the
 * code's decoding is checked here; the design it makes is the service's to build.
 */
export function subscriptionEnemyVerdict(
  held: Pick<Subscription, 'code' | 'pack'>,
  scope: 'all' | 'chosen' | 'pack' = 'all',
): { enemy: true } | { enemy: false; reason: 'not-in-scope' | 'undecodable' | 'not-enemy-code' } {
  if (scope === 'chosen' && held.pack !== undefined)
    return { enemy: false, reason: 'not-in-scope' };
  if (scope === 'pack' && held.pack === undefined) return { enemy: false, reason: 'not-in-scope' };
  try {
    return decodeBuildCode(held.code).enemy
      ? { enemy: true }
      : { enemy: false, reason: 'not-enemy-code' };
  } catch {
    return { enemy: false, reason: 'undecodable' };
  }
}

/** The library's tanks that fight as enemies, in library order, each in its enemy form. */
export function libraryEnemies(library: readonly TankDesign[]): TankDesign[] {
  return library.flatMap((tank) => libraryEnemyForm(tank) ?? []);
}
