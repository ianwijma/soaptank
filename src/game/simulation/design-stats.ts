import type { TankDesign } from '../core/types';
import { tankStats, type StatPart, type TankRole, type TankStats } from './tank-stats';

/** The fields of a stored design that the build decides (plan, section 2: "Stats come from the build"). */
export type CalculatedFields = Pick<
  TankDesign,
  'classId' | 'life' | 'reward' | 'speed' | 'difficulty'
>;

/**
 * The tier, life, reward, speed and difficulty an enemy design stores: the numbers `tankStats`
 * calculates from its parts (role `'enemy'`), which are also what play uses (`playStats`). The
 * editor writes them into every enemy design it saves, so the tank viewer, the tank code and
 * profile validation read the same numbers; nothing in play reads the stored ones.
 */
export function calculatedFields(stats: TankStats): CalculatedFields {
  return {
    classId: stats.tier,
    life: stats.health,
    reward: stats.reward,
    speed: stats.speed,
    difficulty: stats.difficulty,
  };
}

/**
 * The design the editor shows, hands to the save and exports: the tier always comes from the
 * build, and an enemy design also takes the calculated life, reward, speed and difficulty, so
 * whatever was stored or typed before is replaced. A player design (`avatar`) takes the tier and
 * the tier's player speed (`stats` is then the player-role result); its life, reward and
 * difficulty are placeholders today and stay as they are.
 *
 * `normalizeDesign` and the creator both end here, so every door writes the same fields.
 */
export function withCalculatedFields(design: TankDesign, stats: TankStats): TankDesign {
  return {
    ...design,
    ...(design.avatar ? { classId: stats.tier, speed: stats.speed } : calculatedFields(stats)),
  };
}

/**
 * Everything `tankStats` reads of a build: each part's type and committed geometry. Two lists
 * with the same key have the same stats, whatever their keys, links or order of objects.
 */
export function buildKey(parts: readonly StatPart[]): string {
  let key = '';
  for (const p of parts) key += `${p.type},${p.x},${p.y},${p.rotation},${p.scale};`;
  return key;
}

/**
 * `tankStats` remembered for the last build: while its key is unchanged (a drag or a held nudge
 * hands the editor a new parts list every frame, but only a release saves new geometry) the same
 * result comes back without a recount. A recount on the 227-part boss costs about a millisecond.
 *
 * A held nudge does change the saved geometry every tick (it moves the selection's `x`, which
 * changes which cells are covered, so the stats do depend on it). While `held` is true the last
 * result is returned as it is, without even the key, as a drag does for its preview; the editor
 * asks again with `held` false when the nudge ends, and that call recounts if the geometry moved.
 */
export function createStatsMemo(): (
  parts: readonly StatPart[],
  role: TankRole,
  held?: boolean,
) => TankStats {
  let last: { key: string; role: TankRole; stats: TankStats } | null = null;
  return (parts, role, held = false) => {
    if (held && last && last.role === role) return last.stats;
    const key = buildKey(parts);
    if (last && last.key === key && last.role === role) return last.stats;
    const stats = tankStats({ parts, role });
    last = { key, role, stats };
    return stats;
  };
}

/**
 * The design as play and the screens must read it: its derived fields (`classId` for every
 * design; life, reward, speed and difficulty for an enemy; `speed` for a player) are the ones
 * calculated from its parts, whatever was stored, typed in or declared by a tank code. A copy;
 * parts, name, author, id, role and `sourceCode` are never changed.
 *
 * This is the one function every door of a design that did not come out of the creator goes
 * through: profile validation (a stored or `.soapprofile` tank or progression entry), tank code
 * and design file import, the creator's output and the `World` (its constructor inputs and the
 * commands that carry a design). The game's own tanks in `tanks.json` are never passed through
 * it: the table is not rewritten. On a copy of one, only the fields that play recalculates anyway
 * can change (`tests/normalize-design.test.ts`): their stored tier is the calculated one, an
 * avatar's stored speed is its tier's, and their identity is their `sourceCode`.
 */
export function normalizeDesign(design: TankDesign): TankDesign {
  return withCalculatedFields(
    design,
    cachedTankStats(design.parts, design.avatar ? 'player' : 'enemy'),
  );
}

/** How many `tankStats` results the doors keep: a profile holds up to 207 designs (200 + 7). */
const STATS_CACHE_LIMIT = 256;
const statsCache = new Map<string, TankStats>();
/** For tests: how often the doors recounted (`misses`) and how often they reused a result. */
export const statsCacheCounters = { hits: 0, misses: 0 };

/**
 * `tankStats` for the doors, remembered by what it reads of a build (`buildKey`) and the role.
 * Saving a profile that did not change runs every design through `normalizeDesign` again (the
 * stored text is validated afresh, and so is the slot check); the parsed designs are new objects
 * but their builds are the same, so the recount is skipped. The key is the build's own content,
 * never the object, so a design that changed in any field `tankStats` reads (a part's type or
 * geometry, the role) has another key and is recounted. Everything else of a design is copied, not
 * cached. The oldest result is dropped past `STATS_CACHE_LIMIT`.
 */
function cachedTankStats(parts: readonly StatPart[], role: TankRole): TankStats {
  const key = `${role}:${buildKey(parts)}`,
    hit = statsCache.get(key);
  if (hit) {
    statsCacheCounters.hits++;
    // Most recently used goes last, so a profile's worth of designs stays whole.
    statsCache.delete(key);
    statsCache.set(key, hit);
    return hit;
  }
  statsCacheCounters.misses++;
  const stats = tankStats({ parts, role });
  statsCache.set(key, stats);
  if (statsCache.size > STATS_CACHE_LIMIT)
    statsCache.delete(statsCache.keys().next().value as string);
  return stats;
}

/** The stored numbers of an enemy design with no parts: the starting point of a new enemy tank. */
export const EMPTY_ENEMY_FIELDS: CalculatedFields = calculatedFields(
  tankStats({ parts: [], role: 'enemy' }),
);
