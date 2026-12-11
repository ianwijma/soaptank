import {
  BUILT_IN_MIN_HIT,
  PLAYER_MIN_HIT,
  designPartsFromBuild,
  partRadius,
  type TankBuild,
} from '../../../src/game/core/tank-build';
import { decodeBuildCode, isBuildCode } from '../../../src/game/core/tank-code-v2';
import type { TankDesign, TankPart } from '../../../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES } from '../../../src/game/data/catalog';
import { tankStats } from '../../../src/game/simulation/tank-stats';

/*
 * Pure: turns a tanks.json id, a tank code or a parsed tank JSON object into one design. No fs.
 */

export interface LoadedTank {
  name: string;
  /** The tier computed from the body parts (not the stored class). */
  tier: number;
  design: TankDesign;
}

/** Which built-in group a tank id belongs to. */
export type TankGroup = 'players' | 'enemies' | 'bosses';

export const BUILT_IN_GROUPS: Record<TankGroup, readonly TankDesign[]> = {
  players: AVATARS,
  enemies: ENEMIES,
  bosses: BOSSES,
};

/** Every built-in tank, players then enemies then bosses. */
export function builtInTanks(): { group: TankGroup; design: TankDesign }[] {
  return (Object.keys(BUILT_IN_GROUPS) as TankGroup[]).flatMap((group) =>
    BUILT_IN_GROUPS[group].map((design) => ({ group, design })),
  );
}

/** A code read the way the game reads it: the player's hit floor, then the built-in one. */
function readCode(code: string): { build: TankBuild; minHit: number } {
  try {
    return { build: decodeBuildCode(code, PLAYER_MIN_HIT), minHit: PLAYER_MIN_HIT };
  } catch {
    return { build: decodeBuildCode(code, BUILT_IN_MIN_HIT), minHit: BUILT_IN_MIN_HIT };
  }
}

function designOf(name: string, parts: TankPart[], avatar: boolean, extra?: object): TankDesign {
  const role = avatar ? 'player' : 'enemy';
  const tier = tankStats({ parts, role }).tier;
  return {
    id: 'custom',
    name,
    author: '',
    avatar,
    classId: tier,
    life: 0,
    reward: 0,
    speed: 0,
    difficulty: 0,
    parts,
    ...extra,
  };
}

/** A design from a tank code. A code marked for players only reads as an avatar. */
export function designFromCode(code: string, name = 'Code tank'): TankDesign {
  const trimmed = code.trim();
  const { build, minHit } = readCode(trimmed);
  const parts = designPartsFromBuild(build, minHit);
  return designOf(name, parts, build.player, { sourceCode: trimmed });
}

interface JsonPart {
  type: number;
  x?: number;
  y?: number;
  rotation?: number;
  scale?: number;
  twin?: string | number;
  radius?: number;
}
interface TankJson {
  id?: string;
  name?: string;
  avatar?: boolean;
  classId?: number;
  tier?: number;
  code?: string;
  parts?: JsonPart[];
}

function partsFromJson(parts: JsonPart[]): TankPart[] {
  return parts.map((p, i) => ({
    key: `part-${i}`,
    type: p.type,
    twin: typeof p.twin === 'string' ? p.twin : '',
    x: p.x ?? 0,
    y: p.y ?? 0,
    rotation: p.rotation ?? 0,
    scale: p.scale ?? 1,
    radius: p.radius ?? partRadius(p.type),
  }));
}

function fromObject(json: TankJson): LoadedTank {
  const name = json.name ?? json.id ?? 'Tank';
  let design: TankDesign;
  if (typeof json.code === 'string' && json.code) design = designFromCode(json.code, name);
  else if (Array.isArray(json.parts))
    design = designOf(name, partsFromJson(json.parts), json.avatar ?? true);
  else throw new Error('A tank JSON needs a "code" or a "parts" list.');
  if (json.id) design = { ...design, id: json.id };
  if (json.avatar !== undefined) design = { ...design, avatar: json.avatar };
  return { name, tier: design.classId, design };
}

/** The built-in tank with this id (or exact name, ignoring case), if any. */
export function findBuiltIn(idOrName: string): TankDesign | undefined {
  const all = builtInTanks().map((t) => t.design);
  const key = idOrName.trim().toLowerCase();
  return (
    all.find((t) => t.id.toLowerCase() === key) ?? all.find((t) => t.name.toLowerCase() === key)
  );
}

/** Resolve an id, a tank code, or a parsed tank JSON object. */
export function loadTank(input: string | object): LoadedTank {
  if (typeof input === 'object') return fromObject(input as TankJson);
  const text = input.trim();
  const built = findBuiltIn(text);
  if (built) return { name: built.name, tier: tankTier(built), design: built };
  if (isBuildCode(text)) {
    const design = designFromCode(text);
    return { name: design.name, tier: design.classId, design };
  }
  throw new Error(`"${text.slice(0, 40)}" is not a built-in tank id, a tank code or a tank JSON.`);
}

/** The tier computed from a design's parts. */
export function tankTier(design: TankDesign): number {
  return tankStats({ parts: design.parts, role: design.avatar ? 'player' : 'enemy' }).tier;
}
