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
// The tier and level tables live in data/tiers.json; these keep their old names and indexing.
/** Growth bar length per level, indexed by level. A player tank's health comes from its build. */
export const GROWTH_LENGTH: readonly number[] = LEVELS.map((l) => l.growth);
/** At the top level, the boss comes on the first field crossing with at least this much growth. */
export const BOSS_TRIGGER_GROWTH = 1000;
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
/** The largest ring: the last row of the tier table. The editor's workspace extent. */
export const MAX_RING: number = CLASS_RINGS[CLASS_RINGS.length - 1];
export const FIELD_RADIUS = 423.75;
export const BULLET_RADIUS = 415;
/** A volume (0 to 1) moves in this many steps: the sliders, and a stored value is rounded to one. */
export const VOLUME_STEPS = 10;
export const DEFAULT_SETTINGS = {
  drawSize: null,
  soundVolume: 1,
  musicVolume: 1,
  shake: true,
  efficient: false,
  look: 'new',
  reducedMotion: null,
  swapSticks: false,
  aimAssist: true,
  h1: 'KeyW',
  h2: 'KeyS',
  h3: 'KeyA',
  h4: 'KeyD',
  h5: 'KeyP',
  h6: 'KeyQ',
  h7: 'Mouse0',
  h8: 'Space',
  h9: 'KeyM',
  // The pad's buttons. The left stick moves, so the four directions have none.
  g1: '',
  g2: '',
  g3: '',
  g4: '',
  g5: 'Pad9',
  g6: 'Pad5',
  g7: 'Pad7',
  g8: 'Pad6',
  g9: 'Pad8',
} as const;
