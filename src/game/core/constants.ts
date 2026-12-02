import { LEVELS, TIERS } from './tiers';

// All units are per simulation frame.
/** The rules always advance this many steps a second, whatever the frame rate or settings. */
export const STEPS_PER_SECOND = 50;
/** The box the rules compute in: stage pixels around its centre. */
export const SIMULATION_BOX = { width: 550, height: 450, cx: 275, cy: 225 } as const;
/**
 * What is drawn and seen. It starts at the same 550×450 as the simulation box, but the two are
 * separate numbers so one can change without the other (docs/v2-plan.md, section 5, phase 4).
 */
export const VISIBLE_AREA = { width: 550, height: 450, cx: 275, cy: 225 } as const;
/**
 * @deprecated Use SIMULATION_BOX or VISIBLE_AREA. Later pull requests of phase 4 remove this,
 * because the render, services and components layers still use it.
 */
export const STAGE = { width: 550, height: 450, cx: 275, cy: 225 } as const;
// The tier and level tables live in data/tiers.json; these keep their old names and indexing.
/** Health length per level, indexed by level. */
export const MAX_LIFE: readonly number[] = LEVELS.map((l) => l.maxLife);
/** Speed factor per tier, indexed by `classId - 1`. */
export const CLASS_SPEED: readonly number[] = TIERS.map((t) => t.speed);
/** Armor factor per tier, indexed by `classId - 1`. */
export const CLASS_ARMOR: readonly number[] = TIERS.map((t) => t.armor);
/** Weapon points per tier (`classId - 1`), then per level (`level - 1`). */
export const GUN_BUDGET: readonly (readonly number[])[] = TIERS.map((t) => t.gunPoints);
/** The most body pixels per tier; the last tier has no limit. */
export const CLASS_PIXELS: readonly number[] = TIERS.map((t) => t.maxBodyPixels ?? Infinity);
// The creator's rings (symbol 819): authored radii.
export const CLASS_RINGS: readonly number[] = TIERS.map((t) => t.ring);
export const FIELD_RADIUS = 423.75;
export const BULLET_RADIUS = 415;
export const DEFAULT_SETTINGS = {
  zoom: 1,
  sound: true,
  music: true,
  shake: true,
  quality: 'high',
  efficient: false,
  h1: 'KeyW',
  h2: 'KeyS',
  h3: 'KeyA',
  h4: 'KeyD',
  h5: 'KeyP',
  h6: 'KeyQ',
} as const;
