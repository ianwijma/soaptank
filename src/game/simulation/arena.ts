import { FIELD_RADIUS } from '../core/constants';
import { length } from '../core/math';
import type { Tank, TankDesign, Vec } from '../core/types';
import { ENEMIES, tankRadius } from '../data/catalog';
import { playStats, playerHandling } from './play-stats';
import { facesAim } from './player-direction';
import type { World } from './world';

/*
 * The test arena (plan, workstream F): a World made with the arena option has one field and no
 * waves, upgrades or game over. Everything is per step, as in any run: slow motion is the screen
 * stepping the world less often, never the rules scaling anything by time.
 */

/** The damage target's one body part: a Huge Bubble at its natural size. Starting values. */
export const TARGET_PART_TYPE = 1004;
export const TARGET_PART_SCALE = 1;
export const TARGET_PART_RADIUS = 28.75;

/** The damage target's build: one bubble and no weapons or behaviors. */
export const DAMAGE_TARGET: TankDesign = {
  id: 'ARENA-TARGET',
  name: 'Damage target',
  author: '',
  avatar: false,
  classId: 1,
  life: 1,
  reward: 1,
  speed: 0,
  difficulty: 0,
  parts: [
    {
      key: 'target',
      type: TARGET_PART_TYPE,
      twin: '',
      x: 0,
      y: 0,
      rotation: 0,
      scale: TARGET_PART_SCALE,
      radius: TARGET_PART_RADIUS,
    },
  ],
};

/** What the damage target has taken since it was placed. */
export interface TargetDamage {
  /** Hits that did damage. */
  hits: number;
  /** The damage of the latest of them. */
  last: number;
  total: number;
}

/** The damage target in the field, with its count. */
export interface PracticeTarget extends TargetDamage {
  tank: Tank;
}

/**
 * An enemy the arena can spawn, by its design id: a built-in one, or an enemy-role tank of the
 * library (`library`). A player tank is never an opponent (role rule, plan workstream G), and a
 * built-in design wins over a library design with the same id.
 */
export const arenaEnemy = (id: string, library: readonly TankDesign[] = []) =>
  ENEMIES.find((design) => design.id === id) ??
  library.find((design) => design.id === id && !design.avatar);

/** The enemy-role tanks of the library, the ones the arena can spawn besides the built-in ones. */
export const arenaLibraryEnemies = (library: readonly TankDesign[]) =>
  library.filter(
    (design) => !design.avatar && !ENEMIES.some((builtin) => builtin.id === design.id),
  );

/**
 * Whether an enemy spawned at `at` is still inside the field after its first move, by the rule
 * that removes one outside it. One spawned further out would die at once and count as a kill.
 */
export const fitsInField = (design: TankDesign, at: Vec, fieldScale: number) =>
  length(at) + tankRadius(design) / 2 + playStats(design).speed <= FIELD_RADIUS * fieldScale;

/** One hit on the damage target. It loses nothing: the hit is only counted. */
export function countTargetHit(target: PracticeTarget, damage: number) {
  if (damage <= 0) return;
  target.hits++;
  target.last = damage;
  target.total += damage;
}

export interface ArenaReadout {
  /** The player's speed now, in pixels per frame, pushes included. */
  speed: number;
  handling: ReturnType<typeof playerHandling>;
  /** Degrees the hull turns a step at top speed; null when it faces the aim instead. */
  turnRate: number | null;
  invulnerable: boolean;
  /** Null while no damage target is placed. */
  target: TargetDamage | null;
}

/** What the arena's readout shows. Reads the World and changes nothing. */
export function arenaReadout(world: World): ArenaReadout {
  const target = world.practiceTarget;
  const { design } = world.player;
  const handling = playerHandling(design);
  return {
    speed: length(world.player.velocity),
    handling,
    turnRate: facesAim(design) ? null : handling.topSpeed * handling.turnPerSpeed,
    invulnerable: world.invulnerable,
    target: target && { hits: target.hits, last: target.last, total: target.total },
  };
}
