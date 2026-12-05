import type { Tank, TankDesign } from '../core/types';
import { PINATA_LIFE, PINATA_SPEED, costs } from '../data/catalog';
import { MAX_PARTS, TURN_PER_SPEED, handlingOf, tankStats, type Handling } from './tank-stats';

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

const cache = new WeakMap<TankDesign, { parts: TankDesign['parts']; stats: PlayStats }>();

/**
 * The hand-set stored stats of one of the game's own bosses (plan: "Boss stats: Hand-set, for
 * the game's own bosses only"). Only a `Tank` marked `boss` reads these.
 */
function bossStats(design: TankDesign): PlayStats {
  return {
    life: design.life,
    speed: design.speed,
    turnRate: design.speed * TURN_PER_SPEED,
    reward: design.reward,
    difficulty: design.difficulty,
    tier: design.classId,
    weaponPoints: costs(design.parts).gp,
  };
}

/**
 * The hand-set stats of the piñata (plan: "2026-12-05: Piñata tank"): the second exception to
 * calculated stats. Life and speed are the named constants of the catalog; the reward is the
 * design's (0), because each spawned piñata gets its own on its `Tank` (`pinataReward`).
 */
function pinataStats(design: TankDesign): PlayStats {
  return {
    life: PINATA_LIFE,
    speed: PINATA_SPEED,
    turnRate: PINATA_SPEED * TURN_PER_SPEED,
    reward: design.reward,
    difficulty: 0,
    tier: design.classId,
    weaponPoints: 0,
  };
}

function compute(design: TankDesign): PlayStats {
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
 * The stats of a design in play as an enemy: calculated from the parts (`tankStats`, role
 * `'enemy'`) for every design, built-in or made by a player, whatever its id, name or parts. The
 * stored `life`, `reward`, `speed` and `difficulty` of such a design are never read.
 *
 * `boss` is true only for the tank the game's own boss encounter creates (`World` spawning a
 * `rollBossWave` design; `Tank.boss`). Boss treatment is a property of how a tank entered the
 * game, never of what its design looks like: a copy of a boss design that arrives any other way
 * (a profile file, a wave, the roster, the viewer) is calculated like every other design.
 *
 * Calculated once per design object (and again if its `parts` list is replaced): a huge build
 * takes tens of milliseconds, and a wave must not pay that again every frame. A design's parts
 * are not edited in place once it is in play.
 */
export function playStats(design: TankDesign, boss = false, pinata = false): PlayStats {
  if (boss) return bossStats(design);
  if (pinata) return pinataStats(design);
  const hit = cache.get(design);
  if (hit && hit.parts === design.parts) return hit.stats;
  const stats = compute(design);
  cache.set(design, { parts: design.parts, stats });
  return stats;
}

const playerCache = new WeakMap<TankDesign, { build: string; health: number }>();

/** A number as text that tells `0` from `-0`; `String` does not. */
const num = (value: number) => (Object.is(value, -0) ? '-0' : String(value));

/**
 * The build as `tankStats` reads it, as one string: what a cached answer is checked against. Only
 * the fields it reads (`type`, `x`, `y`, `rotation`, `scale`) of the parts it reads (the first
 * `MAX_PARTS`), in a fixed order, behind the part count. A number's text never holds `,` or `;`,
 * so two different builds cannot give one key, and turning a number into text cannot throw. No
 * other field of a part (`twin`, `key`, `radius`) is looked at: they are not read by the stats and
 * a profile may hold anything there.
 */
function buildKey(parts: TankDesign['parts']): string {
  const count = Math.min(parts.length, MAX_PARTS);
  let key = `${count};`;
  for (let i = 0; i < count; i++) {
    const p = parts[i];
    key += `${num(p.type)},${num(p.x)},${num(p.y)},${num(p.rotation)},${num(p.scale)};`;
  }
  return key;
}

/**
 * The health bar's length of a design driven by the player: `tankStats` with role `'player'`, for
 * built-in and player-made tanks alike (plan: "One stat system"; the health bar comes from the
 * tank). The expensive part is calculated once per design object; each call checks the cached
 * answer against the parts' own numbers (a short string), so a design whose parts were changed in
 * place never answers with an old number, live or in a replay. Called when a tank is created, never
 * per frame.
 */
export function playerHealth(design: TankDesign): number {
  const build = buildKey(design.parts);
  const hit = playerCache.get(design);
  if (hit && hit.build === build) return hit.health;
  const health = tankStats({ parts: design.parts, role: 'player' }).health;
  playerCache.set(design, { build, health });
  return health;
}

const handlingCache = new WeakMap<TankDesign, { parts: TankDesign['parts']; handling: Handling }>();

/**
 * How a design drives for the player: acceleration, braking, top speed and hull turn, calculated
 * from its parts (`tankStats`, role `'player'`). The rules and every readout take them from here.
 * Calculated once per design object (and again if its `parts` list is replaced), because it is
 * read every step; as with `playStats`, a design's parts are not edited in place once in play.
 */
export function playerHandling(design: TankDesign): Readonly<Handling> {
  const hit = handlingCache.get(design);
  if (hit && hit.parts === design.parts) return hit.handling;
  const handling = handlingOf(tankStats({ parts: design.parts, role: 'player' }));
  handlingCache.set(design, { parts: design.parts, handling });
  return handling;
}

/**
 * The stats of a tank that fights as an enemy; `null` for the player (whose health is
 * `playerHealth`) and for allies, which keep their stored numbers (allies' life is a fixed 15).
 */
export function enemyStats(
  tank: Pick<Tank, 'side' | 'design' | 'boss' | 'pinata'>,
): PlayStats | null {
  return tank.side === 'enemy' ? playStats(tank.design, tank.boss, tank.pinata === true) : null;
}

/** An actor's speed in pixels per frame, before any status slows it. */
export function actorSpeed(tank: Pick<Tank, 'side' | 'design' | 'boss' | 'pinata'>): number {
  return enemyStats(tank)?.speed ?? tank.design.speed;
}
