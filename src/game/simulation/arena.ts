import { STEPS_PER_SECOND } from '../core/constants';
import { fieldRadius, type FieldSize } from '../core/field-radius';
import { arenaPlace } from '../core/arena-setup';
import { libraryEnemies } from '../core/library-enemy';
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
  /** The hits of the last second of steps: the step each came in and its damage. */
  recent: { frame: number; damage: number }[];
}

/**
 * The damage the target took in the last second: the last `STEPS_PER_SECOND` steps up to and
 * including step `frame`. Counted in steps, like every rule, so slow motion slows it with the game.
 */
export const damagePerSecond = (target: PracticeTarget, frame: number) =>
  target.recent.reduce(
    (sum, hit) => (hit.frame > frame - STEPS_PER_SECOND ? sum + hit.damage : sum),
    0,
  );

/**
 * An enemy the arena can spawn, by its design id: a built-in one, or an enemy-role tank of the
 * library (`library`), a tank for both roles in its enemy form (decision 183). A player-only tank
 * is never an opponent (role rule, plan workstream G), and a built-in design wins over a library
 * design with the same id.
 */
export const arenaEnemy = (id: string, library: readonly TankDesign[] = []) =>
  ENEMIES.find((design) => design.id === id) ??
  libraryEnemies(library).find((design) => design.id === id);

/**
 * The tanks of the library that fight as enemies (the enemy-role ones, and the ones marked for both
 * roles in their enemy form, decision 183), the ones the arena can spawn besides the built-in ones.
 * Two library tanks can share an id; the first one is the one the arena knows (`arenaEnemy`), so
 * only that one is listed.
 */
export const arenaLibraryEnemies = (library: readonly TankDesign[]) => {
  const enemies = libraryEnemies(library);
  return enemies.filter(
    (design, index) =>
      !ENEMIES.some((builtin) => builtin.id === design.id) &&
      enemies.findIndex((other) => other.id === design.id) === index,
  );
};

/** The arena's spawn list by source, after the built-in roster. */
export interface ArenaEnemySources {
  /** The player's own enemy-role tanks (the library). */
  mine: TankDesign[];
  /** The subscribed tanks the player chose, marked usable as an enemy, at the version held. */
  subscribed: TankDesign[];
  /** The tanks that still carry the weekly pack's mark, the same way. */
  weekly: TankDesign[];
  /** All of them, in list order: what the arena's World knows as its enemies. */
  all: TankDesign[];
}

/**
 * What the arena can spawn besides the built-in roster (plan, workstream F; role rule, workstream
 * G): the library's tanks marked usable as an enemy (an enemy-role one, or one for both roles in
 * its enemy form, decision 183), then the subscribed ones and the weekly pack's, each marked
 * usable as an enemy. `subscribed` and `weekly` are `subscribedEnemyDesigns` of the profile's
 * subscriptions, so a tank for both roles is offered (decision 160) and each is at the version
 * held; a tank that is not held is not in them. A design is listed once, in the first source that
 * has its id, and never when a built-in design has it. A tank for the player alone is never
 * listed.
 */
export function arenaEnemySources(
  library: readonly TankDesign[],
  subscribed: readonly TankDesign[] = [],
  weekly: readonly TankDesign[] = [],
): ArenaEnemySources {
  const mine = arenaLibraryEnemies(library);
  const taken = new Set(mine.map((design) => design.id));
  const fresh = (source: readonly TankDesign[]) =>
    arenaLibraryEnemies(source).filter((design) => {
      if (taken.has(design.id)) return false;
      taken.add(design.id);
      return true;
    });
  const followed = fresh(subscribed);
  const packed = fresh(weekly);
  return {
    mine,
    subscribed: followed,
    weekly: packed,
    all: [...mine, ...followed, ...packed],
  };
}

/**
 * The spawn list as it shows now: `sources` is what the World began with, `subscribed` and `weekly`
 * are the subscribed tanks as the profile holds them now (`subscribedEnemyDesigns`). A followed
 * tank that is in neither is no longer held (an unsubscribe, or a removal the workshop reported
 * since) and is left out, though the World still knows its design. Each followed tank is listed
 * under the source it has now: a pack tank the player kept is a chosen one.
 */
export function heldArenaEnemies(
  sources: ArenaEnemySources,
  subscribed: readonly TankDesign[],
  weekly: readonly TankDesign[],
) {
  const began = [...sources.subscribed, ...sources.weekly];
  const held = (now: readonly TankDesign[]) =>
    began.filter((design) => now.some((other) => other.id === design.id));
  const followed = held(subscribed);
  const packed = held(weekly).filter((design) => !followed.includes(design));
  return { mine: sources.mine, followed, packed };
}

/**
 * Whether an enemy spawned at `at` is still inside the field after its first move, by the rule
 * that removes one outside it. One spawned further out would die at once and count as a kill.
 */
export const fitsInField = (design: TankDesign, at: Vec, field: FieldSize) =>
  length(at) + tankRadius(design) / 2 + playStats(design).speed <= fieldRadius(field);

/** How much closer to the middle a large design's spawn point moves at a time. */
const SPAWN_STEP = 10;

/**
 * Where the arena spawns `design`: `distance` from the middle on the far side from the player, or
 * as far out as still fits the field when a large design does not fit there. Null when it fits
 * nowhere.
 */
export function arenaSpawnPoint(
  design: TankDesign,
  player: Vec,
  field: FieldSize,
  distance: number,
): Vec | null {
  for (let reach = distance; reach >= 0; reach -= SPAWN_STEP) {
    const at = arenaPlace(player, reach);
    if (fitsInField(design, at, field)) return at;
  }
  return null;
}

/** One hit on the damage target, in step `frame`. It loses nothing: the hit is only counted. */
export function countTargetHit(target: PracticeTarget, damage: number, frame: number) {
  if (damage <= 0) return;
  target.hits++;
  target.last = damage;
  target.total += damage;
  // Hits older than a second no longer count to the per-second figure: forget them.
  while (target.recent.length && target.recent[0].frame <= frame - STEPS_PER_SECOND)
    target.recent.shift();
  target.recent.push({ frame, damage });
}

export interface ArenaReadout {
  /** The player's speed now, in pixels per frame, pushes included. */
  speed: number;
  handling: ReturnType<typeof playerHandling>;
  /** Degrees the hull turns a step at top speed; null when it faces the aim instead. */
  turnRate: number | null;
  invulnerable: boolean;
  /** Whether enemies shoot. */
  enemyFire: boolean;
  /** Null while no damage target is placed. `perSecond`: the damage of the last 50 steps. */
  target: (TargetDamage & { perSecond: number }) | null;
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
    enemyFire: world.enemyFire,
    target: target && {
      hits: target.hits,
      last: target.last,
      total: target.total,
      perSecond: damagePerSecond(target, world.stats.frames),
    },
  };
}
