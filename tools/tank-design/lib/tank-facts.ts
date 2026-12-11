import { CLASS_PIXELS } from '../../../src/game/core/constants';
import { buildPointsCap, TIERS } from '../../../src/game/core/tiers';
import type { TankDesign } from '../../../src/game/core/types';
import { costs, enemyGunBudget, gunBudget, partById } from '../../../src/game/data/catalog';
import { validateBuild } from '../../../src/game/simulation/designer';
import { editorSaveCheck } from '../../../src/game/simulation/editor-validation';
import { bodyCells } from '../../../src/game/simulation/body-size';
import { tankStats } from '../../../src/game/simulation/tank-stats';
import { overlapOfParts } from './overlap';

/*
 * Pure: numbers about a tank design. "valid" lists the problems the game's own save check finds
 * (as the built-in tank tests apply it: the top level, every part unlocked) plus the twin links
 * that are not reciprocal cycles of 2 to 4 parts. The ring is `ring` and `extent`.
 *
 * Extent, as the game measures a placement (`partExtent` in simulation/designer.ts): a body part
 * counts its centre distance plus `radius * scale`; a weapon part (type >= 2000) counts its centre
 * distance only. The game applies that ring to the editor's current tier below 5 only (tiers 5 and
 * up check the square placement area instead), and built-ins exceed it, so `extent` is information
 * and not a validity rule here: weapons need not sit inside the ring by their own radius.
 */

export interface TankFacts {
  /** Computed from the body cells. */
  tier: number;
  /** The covered grid cells of the body: the number the game turns into the tier. */
  bodyCells: number;
  /** The fewest and most body cells of the computed tier (`max` is null for the top tier). */
  tierRange: { min: number; max: number | null };
  /** The class the design stores, if any. */
  classId: number | undefined;
  parts: number;
  /** Animated body parts: types 1501 to 1505 (limb tentacles are expanded into parts already). */
  animatedParts: number;
  bodyParts: number;
  gp: number;
  bp: number;
  gpCap: number;
  bpCap: number;
  /** Radius of the tier's ring. */
  ring: number;
  /** Largest `|position| + radius * scale` of any body part; weapon parts count `|position|` only. */
  extent: number;
  /** Largest `|position| + radius * scale` of the body parts only (weapons left out). */
  bodyExtent: number;
  /** Largest |x| or |y| of any part's centre. Tier 5 and up allow at most 283.5 (the square). */
  maxCentre: number;
  /** `1 - union / sum` of the body circle areas (0 = no overlap), measured on a 1.5 px raster. */
  overlap: number;
  /** Smallest and largest scale of the weapon parts (the editor allows 0.25 to 3), or null. */
  weaponScaleRange: [number, number] | null;
  bodyTypes: Record<string, number>;
  weapons: Record<string, number>;
  /** Every part has a twin of its type at the same x and the opposite y, within 0.5 px. */
  mirrorSymmetric: boolean;
  valid: string[];
}

const MIRROR_TOLERANCE = 0.5;

function nameOf(type: number): string {
  return partById(type)?.name ?? `Part ${type}`;
}

function count(types: number[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of types) out[nameOf(t)] = (out[nameOf(t)] ?? 0) + 1;
  return out;
}

/** True when the parts are a mirror image of themselves across the long (x) axis. */
export function isMirrorSymmetric(parts: TankDesign['parts']): boolean {
  const free = parts.map((p) => ({ type: p.type, x: p.x, y: p.y }));
  for (const p of parts) {
    const at = free.findIndex(
      (q) =>
        q.type === p.type &&
        Math.abs(q.x - p.x) <= MIRROR_TOLERANCE &&
        Math.abs(q.y + p.y) <= MIRROR_TOLERANCE,
    );
    if (at < 0) return false;
    free.splice(at, 1);
  }
  return true;
}

/**
 * Problems with the parts' keys and twin links: duplicate keys, a twin that names no part, and
 * links that are not a loop of 2 to 4 parts in which each part is named by exactly one other.
 */
export function twinProblems(parts: TankDesign['parts']): string[] {
  const problems: string[] = [];
  const byKey = new Map<string, number>();
  parts.forEach((p, i) => {
    if (byKey.has(p.key)) problems.push(`Two parts share the key "${p.key}".`);
    else byKey.set(p.key, i);
  });
  const named = new Map<string, number>();
  parts.forEach((p) => {
    if (!p.twin) return;
    named.set(p.twin, (named.get(p.twin) ?? 0) + 1);
  });
  const seen = new Set<string>();
  for (const p of parts) {
    if (!p.twin) continue;
    if (p.twin === p.key) problems.push(`Part "${p.key}" is its own twin.`);
    else if (!byKey.has(p.twin))
      problems.push(`Part "${p.key}" has twin "${p.twin}", which is not a part.`);
    else if ((named.get(p.twin) ?? 0) > 1)
      problems.push(`More than one part names "${p.twin}" as its twin.`);
  }
  for (const start of parts) {
    if (!start.twin || seen.has(start.key)) continue;
    const loop: string[] = [];
    let at: TankDesign['parts'][number] | undefined = start;
    while (at && at.twin && !loop.includes(at.key) && loop.length <= 4) {
      loop.push(at.key);
      at = parts[byKey.get(at.twin) ?? -1];
    }
    loop.forEach((k) => seen.add(k));
    const closed = at?.key === start.key;
    if (!closed && loop.every((k) => byKey.has(k)) && at)
      problems.push(`The twin chain from "${start.key}" does not return to it.`);
    else if (!closed && !at) problems.push(`The twin chain from "${start.key}" is broken.`);
    else if (closed && (loop.length < 2 || loop.length > 4))
      problems.push(`The twin group of "${start.key}" has ${loop.length} parts (2 to 4 allowed).`);
  }
  return [...new Set(problems)];
}

export function tankFacts(design: TankDesign): TankFacts {
  const role = design.avatar ? 'player' : 'enemy';
  const { tier } = tankStats({ parts: design.parts, role });
  const { gp, bp } = costs(design.parts);
  const body = design.parts.filter((p) => p.type < 2000);
  const weapons = design.parts.filter((p) => p.type >= 2000);
  // As the game's `partExtent`: body parts add their radius, weapon parts are measured at the centre.
  const extent = Math.max(
    0,
    ...design.parts.map((p) => Math.hypot(p.x, p.y) + (p.type < 2000 ? p.radius * p.scale : 0)),
  );
  const ring = TIERS[tier - 1].ring;
  const cells = bodyCells(design.parts).covered;
  // The stored class decides the caps in the game's own check; a design without one reads as computed.
  const checked = { ...design, classId: design.classId || tier };
  const valid = [...validateBuild(checked, 8, 8), ...twinProblems(design.parts)];
  // The editor's own Save check (placement area and ring), the function Save uses, not a copy of it.
  const placement = editorSaveCheck(design.parts, tier, 8);
  if (placement.invalid.length)
    valid.push(
      `${placement.message} (${placement.invalid.length} part${placement.invalid.length > 1 ? 's' : ''}).`,
    );
  if (design.classId && design.classId !== tier)
    valid.push(`Stored class ${design.classId} but the body computes to tier ${tier}.`);
  const max = CLASS_PIXELS[tier - 1];
  return {
    tier,
    bodyCells: cells,
    tierRange: {
      min: tier > 1 ? CLASS_PIXELS[tier - 2] + 1 : 0,
      max: Number.isFinite(max) ? max : null,
    },
    classId: design.classId || undefined,
    parts: design.parts.length,
    animatedParts: design.parts.filter((p) => p.type >= 1501 && p.type <= 1505).length,
    bodyParts: body.length,
    gp,
    bp,
    gpCap: design.avatar ? gunBudget(tier, 8) : enemyGunBudget(tier),
    bpCap: buildPointsCap(tier),
    ring,
    extent: Math.round(extent * 10) / 10,
    bodyExtent:
      Math.round(Math.max(0, ...body.map((p) => Math.hypot(p.x, p.y) + p.radius * p.scale)) * 10) /
      10,
    maxCentre:
      Math.round(
        Math.max(0, ...design.parts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) * 10,
      ) / 10,
    overlap: Math.round(overlapOfParts(design.parts) * 1000) / 1000,
    weaponScaleRange: weapons.length
      ? [Math.min(...weapons.map((p) => p.scale)), Math.max(...weapons.map((p) => p.scale))]
      : null,
    bodyTypes: count(body.map((p) => p.type)),
    weapons: count(weapons.map((p) => p.type)),
    mirrorSymmetric: isMirrorSymmetric(design.parts),
    valid,
  };
}
