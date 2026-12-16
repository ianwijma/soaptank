import data from '../data/waves.json';
import postBoss from '../data/post-boss-waves.json';
import { growthAtDistance } from '../core/field-radius';
import rules from '../data/rules.json';
import batches from '../data/roster.json';
import { BOSSES, ENEMIES, PINATA, costs, isSupport } from '../data/catalog';
import type { TankDesign } from '../core/types';
import type { SourceMix } from '../core/enemy-sources';
import { Random } from '../core/math';
import { tankRosterIdentity } from '../core/tank-identity';
import { playStats } from './play-stats';
import { bossFieldScale } from './hive-mother';

export interface WaveOption {
  chance: number;
  scale: number;
  /** Inclusive bounds on the whole-number distance. */
  minDistance?: number;
  maxDistance?: number;
  /** Only offered when local tanks are present. */
  needsLocalTanks?: boolean;
  instructions: { key: string; min: number; max: number }[];
}
/**
 * Whether an enemy design fits a wave rule. Life, speed, reward and difficulty are the ones the
 * design has in play (`playStats`: calculated from its parts, stored only for a boss), so a rule
 * picks exactly the tanks that would meet the player. The tier is still the design's `classId`:
 * for every built-in tank it equals the calculated tier (`tests/tank-stats.test.ts`), and every
 * other design is normalised at its door (`normalizeDesign`), so it is the calculated tier too.
 */
export function matchesRule(tank: TankDesign, rule: string): boolean {
  // The piñata is the game's own bonus, never a wave's member (it is also not in `ENEMIES`).
  if (tank === PINATA) return false;
  const c = costs(tank.parts);
  const play = playStats(tank);
  const stats: Record<string, number | boolean> = {
    6: tank.classId,
    7: c.gp,
    8: c.bp,
    11: play.difficulty,
    12: play.speed,
    13: play.reward,
    15: isSupport(tank),
    16: play.life,
  };
  return rule.split(';').every((clause) => {
    const [field, op, raw] = clause.split(',');
    const target = raw === 'true' ? true : raw === 'false' ? false : Number(raw);
    const n = stats[field];
    return op === '1' ? n === target : op === '2' ? n > target : n < target;
  });
}
/** How many clauses of a wave rule a design meets: the best-fit score when none meets them all. */
export function ruleFit(tank: TankDesign, rule: string): number {
  return rule.split(';').filter((clause) => matchesRule(tank, clause)).length;
}
/**
 * The tanks of a pool that fit a rule best (decision 68): those that meet the most of its clauses
 * (`ruleFit`). A tank that matches the rule meets them all.
 */
export function bestFits(pool: readonly TankDesign[], rule: string): TankDesign[] {
  const scores = pool.map((tank) => ruleFit(tank, rule));
  const best = Math.max(...scores);
  return pool.filter((_, i) => scores[i] === best);
}
export function availableWaves(distance: number, includeLocal = false): WaveOption[] {
  const band = distance < 0 ? 'deadhead' : distance < 10 ? 'near' : distance < 20 ? 'mid' : 'far';
  const d = Math.floor(distance); // Distance bounds compare whole numbers.
  return (data[band] as WaveOption[]).filter(
    (w) =>
      (!w.needsLocalTanks || includeLocal) &&
      (w.minDistance === undefined || d >= w.minDistance) &&
      (w.maxDistance === undefined || d <= w.maxDistance),
  );
}
type MixGroup = 'far' | 'tier7' | 'tier8';

/** The share of far, tier 7 and tier 8 waves at a distance after the first boss (percent). */
export function postBossMix(distance: number): Record<MixGroup, number> | null {
  const d = Math.floor(distance);
  const band = postBoss.mix.find(
    (b: { minDistance: number; maxDistance?: number }) =>
      d >= b.minDistance && (b.maxDistance === undefined || d <= b.maxDistance),
  );
  return band ? { far: band.far, tier7: band.tier7, tier8: band.tier8 } : null;
}

/** The mix group of a wave at a distance, drawn from the world's rng. Far when no mix applies. */
function rollMixGroup(distance: number, rng: Random): MixGroup {
  const mix = postBossMix(distance);
  if (!mix) return 'far';
  const ticket = rng.int(0, 99);
  return ticket < mix.far ? 'far' : ticket < mix.far + mix.tier7 ? 'tier7' : 'tier8';
}

/** Tier 7 and tier 8 tanks scale the boss odds by this factor (decision 45). */
export function tierOddsFactor(tier: number): number {
  return tier >= 8 ? 1.5 : 1;
}
/** The chance that an unvisited field is a boss field: tier 7/8 player, after the first boss. */
export function bossChance(distance: number, tier: number): number {
  if (tier < 7) return 0;
  const d = Math.floor(distance);
  return Math.min(0.25, (0.02 + 0.004 * Math.max(0, d - 10)) * tierOddsFactor(tier));
}
/** The chance that an unvisited, non-boss field's wave is a mini boss wave. */
export function miniBossChance(distance: number, tier: number): number {
  if (tier < 7) return 0;
  return Math.min(0.4, (0.08 + 0.006 * Math.floor(distance)) * tierOddsFactor(tier));
}

/**
 * What a wave roll adds after the first boss. Before the boss none of it applies and no extra
 * number is drawn, so a run's rolls up to the boss are as they were.
 */
export interface PostBossRoll {
  /** The player's tier decides the mini boss wave's tier. */
  miniBossTier?: 7 | 8;
}

export function rollWave(
  distance: number,
  rng: Random,
  localTanks: readonly TankDesign[] = [],
  roster?: UnitRoster,
  /** Set after the first boss: the tier 7/8 mix applies from distance 20, see `post-boss-waves.json`. */
  after?: PostBossRoll,
): { scale: number; designs: TankDesign[] } {
  // Fields grow with distance: the size, and the number of tanks in the wave, by the same factor.
  const growth = growthAtDistance(distance);
  let list: WaveOption[];
  if (after?.miniBossTier) {
    list = postBoss.miniBoss[after.miniBossTier === 8 ? 'tier8' : 'tier7'];
  } else {
    const group = after ? rollMixGroup(distance, rng) : 'far';
    list = group === 'far' ? availableWaves(distance, localTanks.length > 0) : postBoss[group];
  }
  // Adding an instruction draws NUM while constructing every available option.
  const options = list.map((option) => ({
    ...option,
    instructions: option.instructions.map((instruction) => ({
      key: instruction.key,
      count: Math.round(rng.int(instruction.min, instruction.max) * growth),
    })),
  }));
  const ticket = rng.int(
    0,
    options.reduce((sum, option) => sum + option.chance, 0),
  );
  let option = options[options.length - 1],
    minimum = 0;
  for (const candidate of options) {
    const maximum = minimum + candidate.chance;
    if (ticket >= minimum && ticket < maximum) {
      option = candidate;
      break;
    }
    minimum = maximum;
  }
  const designs: TankDesign[] = [];
  let previousKey = '',
    previousIndex = -1;
  for (const instruction of option.instructions) {
    const rule = rules[instruction.key as keyof typeof rules];
    const pool = roster
      ? roster.tanksFor(instruction.key)
      : [...ENEMIES, ...localTanks].filter((t) => !t.avatar && matchesRule(t, rule));
    if (instruction.key !== previousKey) previousIndex = -1;
    let index = 0;
    if (pool.length > 1)
      do {
        index = rng.int(0, pool.length - 1);
      } while (index === previousIndex);
    previousKey = instruction.key;
    previousIndex = index;
    for (let i = 0; i < instruction.count; i++) designs.push(pool[index]);
  }
  return { scale: option.scale * growth, designs };
}
/** The bosses a boss field may roll at a distance and tier. */
export function bossPool(distance: number, tier: number, firstBoss = false): readonly TankDesign[] {
  // The very first boss encounter always meets the first boss.
  if (firstBoss) return BOSSES.slice(0, 1);
  // The second boss (the Hive Mother) joins only far out (distance 30) or for a tier 8 tank.
  return Math.floor(distance) >= HIVE_MIN_DISTANCE || tier >= HIVE_MIN_TIER
    ? BOSSES
    : BOSSES.slice(0, 1);
}
/** The Hive Mother may be rolled at this distance, or with a tank of this tier (decision 37). */
export const HIVE_MIN_DISTANCE = 30;
export const HIVE_MIN_TIER = 8;
/** One boss of the pool, uniformly; its field has the size that boss asks for. */
export function rollBossWave(
  rng: Random,
  pool: readonly TankDesign[] = BOSSES,
): { scale: number; designs: TankDesign[] } {
  const boss = pool[rng.int(1, pool.length) - 1];
  return { scale: bossFieldScale(boss), designs: [boss] };
}
export class UnitRoster {
  units = new Map<string, TankDesign[]>();
  stage = 1;
  traversed = 0;
  private tenLoaded = false;
  /** After-boss keys that hold only the built-in tank `tanksFor` gave them, not yet loaded. */
  private pendingAfterBoss = new Set<string>();
  /**
   * Read-only record for feedback reports: the keys `tanksFor` served with a stand-in, with the
   * stand-in's tank ids. Rules never read it, a save does not hold it, and it takes no random draw.
   */
  readonly standIns = new Map<
    string,
    { kind: 'community-best-fit' | 'builtin'; tanks: string[] }
  >();
  /** The community tanks of the pool: none for a run of built-in tanks only. */
  readonly localTanks: readonly TankDesign[];
  /**
   * `mix` says how the community tanks meet the built-in ones: `builtin` leaves them out, `mixed`
   * picks uniformly from every tank that matches the rule, built-in or not, and `community` picks
   * from the community tanks alone (a rule none matches takes the one that fits best, see
   * `tanksFor`).
   */
  constructor(
    private rng: Random,
    localTanks: readonly TankDesign[] = [],
    private mix: SourceMix = 'mixed',
  ) {
    this.localTanks = mix === 'builtin' ? [] : localTanks;
    this.load(batches.initial);
  }
  /** The roster as plain data. The tank lists are the live ones: copy to keep them. */
  snapshot() {
    return {
      units: [...this.units].map(([key, tanks]) => ({ key, tanks })),
      stage: this.stage,
      traversed: this.traversed,
      tenLoaded: this.tenLoaded,
    };
  }
  /** Takes over what `snapshot` gave, in place of what this roster picked. */
  restore(saved: ReturnType<UnitRoster['snapshot']>) {
    this.units = new Map(saved.units.map(({ key, tanks }) => [key, [...tanks]]));
    this.stage = saved.stage;
    this.traversed = saved.traversed;
    this.tenLoaded = saved.tenLoaded;
    this.pendingAfterBoss.clear();
    this.standIns.clear();
  }
  /**
   * The tanks a wave takes for a rule key. A key with none, because no enabled tank matches its
   * rule, takes the community tank that fits it best in a community-only run (decision 68), else a
   * built-in tank, so no wave comes up short. Every rule matches a built-in enemy (never the
   * piñata, which is not in `ENEMIES`). A built-in pick is kept under the key like a loaded
   * one, so its kills count there, unless the roster already lists that tank: then it stays under
   * its own key, which a second listing could take from it (`lookupKey`). A community stand-in is
   * never kept: its kills count under the key a load gave it, if any.
   */
  tanksFor(key: string): TankDesign[] {
    const loaded = this.units.get(key);
    if (loaded?.length) return loaded;
    const rule = rules[key as keyof typeof rules];
    // Community only takes no built-in tank (decision 68): the chosen tank that fits the rule best
    // stands in. A pool with no community tank at all keeps the built-in one.
    const community = this.mix === 'community' ? this.localTanks.filter((t) => !t.avatar) : [];
    const pool = community.length
      ? bestFits(community, rule)
      : ENEMIES.filter((t) => matchesRule(t, rule));
    const list = [pool[this.rng.int(0, pool.length - 1)]];
    // A community stand-in is not kept under the key: a later load finds the key empty, and the
    // roster holds nothing a save would have to mark as a stand-in, so a restored run goes on as
    // the unbroken one does.
    this.standIns.set(key, {
      kind: community.length ? 'community-best-fit' : 'builtin',
      tanks: [list[0].id],
    });
    if (community.length) return list;
    if (!this.lookupKey(tankRosterIdentity(list[0]))) {
      this.units.set(key, list);
      // A key of the after-boss batch kept this way has not been loaded: its load is still due.
      if (batches.afterBoss.includes(key)) this.pendingAfterBoss.add(key);
    }
    return list;
  }
  /** Walks the key-sorted unit table and returns its first exact identity match. */
  lookupKey(identity: string): string {
    for (const key of [...this.units.keys()].sort())
      if (this.units.get(key)!.some((tank) => tankRosterIdentity(tank) === identity)) return key;
    return '';
  }
  private load(keys: readonly string[]) {
    for (const key of keys) {
      const rule = rules[key as keyof typeof rules];
      const local = this.localTanks.filter((t) => !t.avatar && matchesRule(t, rule));
      const builtin = ENEMIES.filter((t) => matchesRule(t, rule));
      // Mixed odds are uniform over the tanks that fit, so a rule with many community tanks and
      // few built-in ones shows mostly the community ones (decided on 2026-12-06).
      const pool = this.mix === 'community' ? local : [...local, ...builtin];
      if (!pool.length) continue;
      // The built-in tank `tanksFor` kept under a key not loaded yet is a stand-in: the load
      // replaces it. A community-only roster keeps no stand-in at all (`tanksFor`).
      // A replaced stand-in is gone from the key, so it no longer counts as a fallback.
      if (this.pendingAfterBoss.has(key)) this.standIns.delete(key);
      const list = this.pendingAfterBoss.has(key) ? [] : (this.units.get(key) ?? []),
        tank = pool[this.rng.int(0, pool.length - 1)];
      if (!list.some((t) => t.id === tank.id)) list.push(tank);
      this.units.set(key, list);
      this.pendingAfterBoss.delete(key);
    }
  }
  update(distance: number, afterFirstBoss = false) {
    this.traversed++;
    // Tier 7/8 keys join the roster only after the first boss (never through the batches above).
    // A first wave of a tier 7 or 8 rule may have kept a built-in tank under its key already
    // (`tanksFor`): that does not count as loaded.
    if (
      afterFirstBoss &&
      (!this.units.has(batches.afterBoss[0]) || this.pendingAfterBoss.has(batches.afterBoss[0]))
    )
      this.load(batches.afterBoss);
    const suffix = this.localTanks.length ? 'Local' : 'Default';
    if (distance >= 7 && this.stage === 1) {
      this.load(batches[`seven${suffix}`]);
      this.stage = 2;
    } else if (distance >= 17 && this.stage === 2) {
      this.load(batches.seventeen);
      this.stage = 3;
    }
    if (this.traversed >= 10 && !this.tenLoaded) {
      this.load(batches[`ten${suffix}`]);
      this.tenLoaded = true;
    }
    if (this.traversed % 15 === 0 && distance >= 30) this.load(batches[`repeat${suffix}`]);
  }
}
