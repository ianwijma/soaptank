import {
  BUILT_IN_MIN_HIT,
  PLAYER_MIN_HIT,
  canonicalBuild,
  designPartsFromBuild,
  marksOfDesign,
  partRadius,
  type TankBuild,
} from '../../../src/game/core/tank-build';
import { decodeBuildCode, encodeBuildCode, isBuildCode } from '../../../src/game/core/tank-code-v2';
import type { TankDesign, TankPart } from '../../../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES } from '../../../src/game/data/catalog';
import { tankStats } from '../../../src/game/simulation/tank-stats';
import { expandLimbs, type Limb } from './limbs';

/*
 * Pure: turns a tanks.json id, a tank code or a parsed tank JSON object into one design. No fs.
 */

export interface LoadedTank {
  name: string;
  /** The tier computed from the body parts (not the stored class). */
  tier: number;
  design: TankDesign;
  /** Set when the input held both a code and parts that disagree. */
  warning?: string;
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

/**
 * The tank code of a design's parts, as the editor loads it: the canonical build with the
 * design's player or enemy mark. Mirror twins are kept when the parts have them.
 */
export function designCode(design: TankDesign): string {
  return encodeBuildCode(canonicalBuild(design.parts, marksOfDesign(design.avatar)));
}

function sameCode(code: string, design: TankDesign): boolean {
  try {
    return designCode(design) === code;
  } catch {
    return false;
  }
}

interface JsonPart {
  type: number;
  x?: number;
  y?: number;
  rotation?: number;
  scale?: number;
  /** A key (string) or the index in the "parts" list (number) of the next part of the mirror group. */
  twin?: string | number;
  radius?: number;
  /** A name for the part; default `part-<index>`. Twins may refer to it. */
  key?: string;
  /** Add a copy mirrored across y = 0 (y -> -y, rotation -> -rotation), linked as twins. */
  mirror?: boolean;
}
interface TankJson {
  id?: string;
  name?: string;
  avatar?: boolean;
  classId?: number;
  tier?: number;
  code?: string;
  parts?: JsonPart[];
  /** Runs of parts along a path; expanded after "parts" (see lib/limbs.ts). */
  limbs?: Limb[];
}

/**
 * Parts of a tank JSON. A part keeps its `key` (default `part-<index>`). `twin` is a key or an
 * index into the list; a reference to nothing stays as written so `tankFacts` reports it.
 * `"mirror": true` adds a copy after the part, mirrored across y = 0 and twinned with it; a part
 * on y = 0 gets no copy.
 */
export function partsFromJson(parts: JsonPart[]): TankPart[] {
  const keys = parts.map((p, i) => p.key ?? `part-${i}`);
  const out: TankPart[] = [];
  parts.forEach((p, i) => {
    const y = p.y ?? 0;
    const copy = p.mirror === true && y !== 0;
    if (copy && p.twin !== undefined)
      throw new Error(`Part ${i} has both "mirror" and "twin"; use one of them.`);
    const twin =
      typeof p.twin === 'string' ? p.twin : typeof p.twin === 'number' ? keyAt(keys, p.twin) : '';
    const part: TankPart = {
      key: keys[i],
      type: p.type,
      twin: copy ? `${keys[i]}-mirror` : twin,
      x: p.x ?? 0,
      y,
      rotation: p.rotation ?? 0,
      scale: p.scale ?? 1,
      radius: p.radius ?? partRadius(p.type),
    };
    out.push(part);
    if (copy)
      out.push({
        ...part,
        key: `${keys[i]}-mirror`,
        twin: keys[i],
        y: -y,
        rotation: part.rotation === 0 ? 0 : -part.rotation,
      });
  });
  return out;
}

/** The key of list index `at`; a missing index gives a key nothing has, so it is reported. */
function keyAt(keys: string[], at: number): string {
  return keys[at] ?? `missing-part-${at}`;
}

function fromObject(json: TankJson): LoadedTank {
  const name = json.name ?? json.id ?? 'Tank';
  let design: TankDesign;
  let warning: string | undefined;
  const code = typeof json.code === 'string' ? json.code.trim() : '';
  if (Array.isArray(json.parts) || Array.isArray(json.limbs)) {
    // "parts" (with "limbs" expanded after them) wins over "code" when both are given.
    const listed = [...(json.parts ?? []), ...expandLimbs(json.limbs ?? [])];
    design = designOf(name, partsFromJson(listed), json.avatar ?? true);
    if (code && !sameCode(code, design))
      warning = 'code ignored, parts used (the code differs from the parts)';
  } else if (code) design = designFromCode(code, name);
  else throw new Error('A tank JSON needs a "code" or a "parts" list.');
  if (json.id) design = { ...design, id: json.id };
  if (json.avatar !== undefined) design = { ...design, avatar: json.avatar };
  return { name, tier: design.classId, design, ...(warning ? { warning } : {}) };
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
