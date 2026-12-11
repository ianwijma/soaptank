import type { TankDesign } from '../../../src/game/core/types';
import { BUILT_IN_GROUPS, tankTier } from './tank-load';
import {
  styleFlags,
  styleMetrics,
  styleReference,
  type StyleFlag,
  type StyleMetrics,
  type StyleReference,
} from './style';

/*
 * The built-in tanks as the house-style reference: players and enemies of tier 1 to 6 give the range
 * (min..max plus a small margin, so none of them is flagged). The first boss (lowest tier, first
 * listed on a tie) is reported but not range-defining. Computed on every call from the game's own
 * data; cheap, so nothing is cached.
 */

export interface HouseEntry {
  group: 'players' | 'enemies' | 'bosses';
  id: string;
  name: string;
  tier: number;
  metrics: StyleMetrics;
}

export function firstBoss(): TankDesign {
  const bosses = [...BUILT_IN_GROUPS.bosses];
  return bosses.reduce((best, b) => (tankTier(b) < tankTier(best) ? b : best), bosses[0]);
}

/** Every built-in tank with its metrics. */
export function houseEntries(): HouseEntry[] {
  const out: HouseEntry[] = [];
  for (const group of ['players', 'enemies', 'bosses'] as const)
    for (const design of BUILT_IN_GROUPS[group])
      out.push({
        group,
        id: design.id,
        name: design.name,
        tier: tankTier(design),
        metrics: styleMetrics(design),
      });
  return out;
}

/**
 * The entries the reference range is taken from: players and enemies of tier 1 to 6. The boss is
 * reported (--style-ref, "firstBoss") but does not define the range: it is an outlier, and a range
 * stretched to it would let loose tanks through.
 */
export function referenceEntries(entries: readonly HouseEntry[] = houseEntries()): HouseEntry[] {
  return entries.filter((e) => e.group !== 'bosses' && e.tier <= 6);
}

export function houseReference(entries: readonly HouseEntry[] = houseEntries()): StyleReference {
  return styleReference(referenceEntries(entries).map((e) => e.metrics));
}

/** Metrics, reference range and flags of one design against the built-in tanks. */
export function styleOf(
  design: Pick<TankDesign, 'parts'>,
  reference: StyleReference = houseReference(),
): { style: StyleMetrics; styleFlags: StyleFlag[]; reference: StyleReference } {
  const style = styleMetrics(design);
  return { style, styleFlags: styleFlags(style, reference), reference };
}
