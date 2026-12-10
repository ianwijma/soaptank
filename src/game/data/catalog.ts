import { hypot } from '../core/exact-math';
import partData from './parts.json';
import tankData from './tanks.json';
import type { PartDefinition, TankDesign, TankPart } from '../core/types';
import { GUN_BUDGET } from '../core/constants';
import { BUILT_IN_MIN_HIT, designPartsFromBuild } from '../core/tank-build';
import { decodeBuildCode } from '../core/tank-code-v2';
export const PARTS: readonly PartDefinition[] = partData;
export const PART_BY_ID = new Map(PARTS.map((p) => [p.id, p]));
export function partById(id: number) {
  return PART_BY_ID.get(id === 2013 ? 5003 : id);
}
/**
 * A built-in tank as `tanks.json` holds it: its header fields (the boss's are its trusted, hand-set
 * stats) and its full code. The parts, their keys and hit circles come from the code.
 */
interface BuiltInTankEntry {
  id: string;
  name: string;
  author: string;
  avatar: boolean;
  classId: number;
  life: number;
  reward: number;
  speed: number;
  difficulty: number;
  code: string;
}
/**
 * The design of a built-in tank; its id and code are its roster identity. This is the one
 * place that reads a code with the lower hit size floor (decision 84): the Boss's hit circles are
 * hand-set and some are smaller than its art. A code a player brings in is never read this way.
 */
function builtInDesign({ code, ...header }: BuiltInTankEntry): TankDesign {
  return {
    sourceCode: code,
    ...header,
    parts: designPartsFromBuild(decodeBuildCode(code, BUILT_IN_MIN_HIT), BUILT_IN_MIN_HIT),
  };
}
export const AVATARS: readonly TankDesign[] = tankData.avatar_defaults.map(builtInDesign);
export const ENEMIES: readonly TankDesign[] = tankData.enemy_tanks.map(builtInDesign);
export const BOSSES: readonly TankDesign[] = tankData.bosses.map(builtInDesign);
/** The piñata's hand-set life: any hit destroys it (plan: "2026-12-05: Piñata tank"). */
export const PINATA_LIFE = 1;
/** The piñata's hand-set speed in pixels per frame: slower than a tier-1 player, quicker than most enemies. */
export const PINATA_SPEED = 2.5;
const PINATA_BODY = ENEMIES.find((tank) => tank.id === 'E10000027')!;
/**
 * The piñata tank: the body of the built-in Decoy Tank with its weapon removed. A separate export
 * like `BOSSES`: it is never in `ENEMIES`, so no wave rule or roster can pick it. Its stats are
 * hand-set (`playStats` with `pinata`); its reward is set per spawned tank (`pinataReward`).
 */
export const PINATA: TankDesign = {
  id: 'P10000001',
  name: 'Piñata',
  author: PINATA_BODY.author,
  avatar: false,
  classId: 1,
  life: PINATA_LIFE,
  reward: 0,
  speed: PINATA_SPEED,
  difficulty: 0,
  // Only the bubble bodies: weapons (4xxx) and behaviors (6xxx) are left out.
  parts: PINATA_BODY.parts.filter((part) => part.type < 2000),
};
export const STARTER = AVATARS[0];
export function costs(parts: readonly Pick<TankPart, 'type'>[]) {
  return parts.reduce(
    (v, p) => ({ bp: v.bp + (partById(p.type)?.bp ?? 0), gp: v.gp + (partById(p.type)?.gp ?? 0) }),
    { bp: 0, gp: 0 },
  );
}
export function tankRadius(design: TankDesign) {
  return Math.max(10, ...design.parts.map((p) => hypot(p.x, p.y) + p.radius));
}
export function gunBudget(classId: number, level: number) {
  return GUN_BUDGET[classId - 1]?.[Math.max(0, level - 1)] ?? 0;
}
/** Enemy weapon points are this much of the tier's top-level gun budget (decision 41). */
export const ENEMY_BUDGET_FACTOR = 1.5;
/**
 * The weapon points an enemy tank of this tier may carry: one and a half times the budget at the
 * last level the gun table lists (its length, not `MAX_LEVEL`), for every tier.
 */
export function enemyGunBudget(classId: number) {
  const levels = GUN_BUDGET[classId - 1]?.length ?? 0;
  return Math.floor(gunBudget(classId, levels) * ENEMY_BUDGET_FACTOR);
}
export function isSupport(t: TankDesign) {
  return t.parts.some((p) => [4003, 4024, 6002].includes(p.type));
}
/**
 * The formula for the stored `difficulty` field of a saved or decoded design, fed with its stored
 * life, reward and speed. It is not what the game plays with: the wave rules and the viewer read
 * the difficulty `playStats` calculates from the parts.
 */
export function difficulty(t: TankDesign) {
  return Math.round(
    (1 / (5 - t.speed) + 1) * (costs(t.parts).gp / 2 - 0.2) +
      Math.sqrt(t.life) / 10 -
      t.reward / t.life +
      0.4,
  );
}
