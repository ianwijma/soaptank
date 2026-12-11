import { buildPointsCap, TIERS } from '../../../src/game/core/tiers';
import type { TankDesign } from '../../../src/game/core/types';
import { costs, enemyGunBudget, gunBudget, partById } from '../../../src/game/data/catalog';
import { validateBuild } from '../../../src/game/simulation/designer';
import { tankStats } from '../../../src/game/simulation/tank-stats';

/*
 * Pure: numbers about a tank design. "valid" lists the problems the game's own save check finds
 * (as the built-in tank tests apply it: the top level, every part unlocked). The ring is `ring`
 * and `extent`: the game checks it only for tiers 1 to 5 and built-ins exceed it.
 */

export interface TankFacts {
  /** Computed from the body cells. */
  tier: number;
  /** The class the design stores, if any. */
  classId: number | undefined;
  parts: number;
  bodyParts: number;
  gp: number;
  bp: number;
  gpCap: number;
  bpCap: number;
  /** Radius of the tier's ring. */
  ring: number;
  /** Largest `|position| + radius * scale` of any part. */
  extent: number;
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

export function tankFacts(design: TankDesign): TankFacts {
  const role = design.avatar ? 'player' : 'enemy';
  const { tier } = tankStats({ parts: design.parts, role });
  const { gp, bp } = costs(design.parts);
  const body = design.parts.filter((p) => p.type < 2000);
  const weapons = design.parts.filter((p) => p.type >= 2000);
  const extent = Math.max(0, ...design.parts.map((p) => Math.hypot(p.x, p.y) + p.radius * p.scale));
  const ring = TIERS[tier - 1].ring;
  // The stored class decides the caps in the game's own check; a design without one reads as computed.
  const checked = { ...design, classId: design.classId || tier };
  const valid = validateBuild(checked, 8, 8);
  if (design.classId && design.classId !== tier)
    valid.push(`Stored class ${design.classId} but the body computes to tier ${tier}.`);
  return {
    tier,
    classId: design.classId || undefined,
    parts: design.parts.length,
    bodyParts: body.length,
    gp,
    bp,
    gpCap: design.avatar ? gunBudget(tier, 8) : enemyGunBudget(tier),
    bpCap: buildPointsCap(tier),
    ring,
    extent: Math.round(extent * 10) / 10,
    bodyTypes: count(body.map((p) => p.type)),
    weapons: count(weapons.map((p) => p.type)),
    mirrorSymmetric: isMirrorSymmetric(design.parts),
    valid,
  };
}
