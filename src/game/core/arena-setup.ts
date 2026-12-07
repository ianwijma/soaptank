import { length } from './math';
import type { TankDesign, Vec } from './types';

/** How far from the field's middle the arena screen puts what it places. Starting values. */
export const ARENA_SPAWN_DISTANCE = 200;
export const ARENA_TARGET_DISTANCE = 150;

/**
 * The id the arena gives an enemy tank tested from the editor. The arena looks an enemy up by id
 * and a built-in tank wins, so the editor's build (which may carry a built-in tank's id) gets one
 * of its own.
 */
export const ARENA_EDITOR_TEST_ID = 'ARENA-EDITOR-TEST';

/**
 * A point that far from the field's middle, on the far side of it from the player (to the left when
 * the player is in the middle, away from the arena panel on the right): inside the field wherever
 * the player is, and not on them.
 */
export function arenaPlace(player: Vec, distance: number): Vec {
  const away = length(player);
  if (away < 1) return { x: -distance, y: 0 };
  // `|| 0`: never -0, which a recording cannot hold.
  return { x: (-player.x / away) * distance || 0, y: (-player.y / away) * distance || 0 };
}

/**
 * The tank the arena drives: the one a caller chose, or else the last one of the saved progression
 * (the latest run's highest), or the basic tank.
 */
export const arenaTank = (
  progression: readonly TankDesign[],
  basic: TankDesign,
  chosen: TankDesign | null = null,
) => chosen ?? progression.at(-1) ?? basic;

/** Whether the arena can drive a design: a player tank (`avatar`), not an enemy one. */
export const drivableInArena = (design: TankDesign) => design.avatar;
