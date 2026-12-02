import type { Tank, TankDesign } from '../core/types';
import { tankRosterIdentity } from '../core/tank-identity';
import { BOSSES, costs } from '../data/catalog';
import { TURN_PER_SPEED, tankStats } from './tank-stats';

/**
 * What a design is worth in play as an ENEMY: the one answer to "what are this design's stats"
 * (plan, workstream K). Everything that reads an enemy's life, speed, turn rate, reward or
 * difficulty goes through here: tank creation, movement and turning, target lead, bubble drops,
 * the wave rules and the viewer.
 */
export interface PlayStats {
  /** Health when it appears (`maxLife` of the tank). */
  life: number;
  /** Pixels per frame. */
  speed: number;
  /** Degrees per frame. */
  turnRate: number;
  /** Bubbles dropped when it is destroyed. */
  reward: number;
  difficulty: number;
  /** The design's class; the wave rules still read `design.classId` (see `matchesRule`). */
  tier: number;
  weaponPoints: number;
}

/**
 * The game's own bosses: a design that is, field for field, one of `BOSSES`. They keep their
 * hand-set stored stats (plan: "Boss stats: Hand-set, for the game's own bosses only"). Matching
 * the whole design (`tankRosterIdentity`: id, name, numbers and parts, or the encoded source)
 * and not just the id means a copy of a boss is still the boss, and a player's tank that merely
 * borrows a boss's id is not.
 */
const BOSS_IDENTITIES = new Set(BOSSES.map(tankRosterIdentity));

const cache = new WeakMap<TankDesign, { parts: TankDesign['parts']; stats: PlayStats }>();

function compute(design: TankDesign): PlayStats {
  if (BOSS_IDENTITIES.has(tankRosterIdentity(design)))
    return {
      life: design.life,
      speed: design.speed,
      turnRate: design.speed * TURN_PER_SPEED,
      reward: design.reward,
      difficulty: design.difficulty,
      tier: design.classId,
      weaponPoints: costs(design.parts).gp,
    };
  const s = tankStats({ parts: design.parts, role: 'enemy' });
  return {
    life: s.health,
    speed: s.speed,
    turnRate: s.turnRate,
    reward: s.reward,
    difficulty: s.difficulty,
    tier: s.tier,
    weaponPoints: s.weaponPoints,
  };
}

/**
 * The stats of a design in play as an enemy: stored for a boss, calculated from the parts
 * (`tankStats`, role `'enemy'`) for every other design, built-in or made by a player. The stored
 * `life`, `reward`, `speed` and `difficulty` of such a design are never read. Calculated once
 * per design object (and again if its `parts` list is replaced): a huge build takes tens of
 * milliseconds, and a wave must not pay that again every frame. A design's parts are not edited
 * in place once it is in play.
 */
export function playStats(design: TankDesign): PlayStats {
  const hit = cache.get(design);
  if (hit && hit.parts === design.parts) return hit.stats;
  const stats = compute(design);
  cache.set(design, { parts: design.parts, stats });
  return stats;
}

/**
 * The calculated stats of a tank that fights as an enemy; `null` for the player and for allies,
 * which keep their stored numbers (allies' life is a fixed 15).
 */
export function enemyStats(tank: Pick<Tank, 'side' | 'design'>): PlayStats | null {
  return tank.side === 'enemy' ? playStats(tank.design) : null;
}

/** An actor's speed in pixels per frame, before any status slows it. */
export function actorSpeed(tank: Pick<Tank, 'side' | 'design'>): number {
  return enemyStats(tank)?.speed ?? tank.design.speed;
}
