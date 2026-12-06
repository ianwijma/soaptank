import data from '../data/waves.json';
import rules from '../data/rules.json';
import batches from '../data/roster.json';
import { BOSSES, ENEMIES, PINATA, costs, isSupport } from '../data/catalog';
import type { TankDesign } from '../core/types';
import type { SourceMix } from '../core/enemy-sources';
import { Random } from '../core/math';
import { tankRosterIdentity } from '../core/tank-identity';
import { playStats } from './play-stats';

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
export function rollWave(
  distance: number,
  rng: Random,
  localTanks: readonly TankDesign[] = [],
  roster?: UnitRoster,
): { scale: number; designs: TankDesign[] } {
  // Adding an instruction draws NUM while constructing every available option.
  const options = availableWaves(distance, localTanks.length > 0).map((option) => ({
    ...option,
    instructions: option.instructions.map((instruction) => ({
      key: instruction.key,
      count: rng.int(instruction.min, instruction.max),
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
  return { scale: option.scale, designs };
}
/** The boss table has a sentinel at0; the roll still draws for a singleton. */
export function rollBossWave(rng: Random): { scale: number; designs: TankDesign[] } {
  return { scale: 1, designs: [BOSSES[rng.int(1, BOSSES.length) - 1]] };
}
export class UnitRoster {
  units = new Map<string, TankDesign[]>();
  stage = 1;
  traversed = 0;
  private tenLoaded = false;
  /** The community tanks of the pool: none for a run of built-in tanks only. */
  readonly localTanks: readonly TankDesign[];
  /**
   * `mix` says how the community tanks meet the built-in ones: `builtin` leaves them out, `mixed`
   * picks uniformly from every tank that matches the rule, built-in or not, and `community` picks
   * from the community tanks alone while one matches (a rule none matches takes a built-in tank,
   * see `tanksFor`).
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
  }
  /**
   * The tanks a wave takes for a rule key. A key with none, because no enabled tank matches its
   * rule, takes a built-in tank, so no wave comes up short. Every rule matches a built-in enemy
   * (never the piñata, which is not in `ENEMIES`). The pick is kept under the key like a loaded
   * one, so its kills count there, unless the roster already lists that tank: then it stays under
   * its own key, which a second listing could take from it (`lookupKey`).
   */
  tanksFor(key: string): TankDesign[] {
    const loaded = this.units.get(key);
    if (loaded?.length) return loaded;
    const rule = rules[key as keyof typeof rules];
    const builtin = ENEMIES.filter((t) => matchesRule(t, rule));
    const list = [builtin[this.rng.int(0, builtin.length - 1)]];
    if (!this.lookupKey(tankRosterIdentity(list[0]))) this.units.set(key, list);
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
      const list = this.units.get(key) ?? [],
        tank = pool[this.rng.int(0, pool.length - 1)];
      if (!list.some((t) => t.id === tank.id)) list.push(tank);
      this.units.set(key, list);
    }
  }
  update(distance: number) {
    this.traversed++;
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
