import { readFileSync, writeFileSync } from 'node:fs';
import {
  BUILT_IN_MIN_HIT,
  HIT_UNIT,
  canonicalBuild,
  designPartsFromBuild,
  marksOfDesign,
  partRadius,
} from '../../src/game/core/tank-build';
import { decodeBuildCode, encodeBuildCode } from '../../src/game/core/tank-code-v2';
import type { TankDesign, TankPart } from '../../src/game/core/types';

/**
 * One-off conversion of the built-in tanks from their old form (an encrypted code and a list of
 * parts) to the new one: the new full code, with the header fields beside it. Run once by
 * `bun run convert-builtin-tanks`; the file it writes is the hand-maintained source from then on.
 *
 * Name, author, id, tier, life, reward, speed and difficulty stay as they are: they are the tank's
 * data beside its code (and the boss's are the trusted, hand-set stats). Parts, keys, radii and the
 * old code are gone; the parts come back from the code.
 *
 * A part whose old radius is not its art's becomes a hit size: the radius over the art's, to a
 * millionth, so the hit circle comes out of the code exactly as it was (decisions 63 and 84: the
 * Boss's smaller-than-art circles too, which only this data may hold). The converter reads the
 * code back and refuses a tank whose parts, twins or radii differ from the old ones.
 */
export interface BuiltInTankEntry {
  id: string;
  name: string;
  author: string;
  avatar: boolean;
  classId: number;
  life: number;
  reward: number;
  speed: number;
  difficulty: number;
  /** The new full code (`ST2.…`) of the tank's build. */
  code: string;
}
export interface BuiltInTankFile {
  avatar_defaults: BuiltInTankEntry[];
  enemy_tanks: BuiltInTankEntry[];
  bosses: BuiltInTankEntry[];
}
type OldFile = Record<keyof BuiltInTankFile, TankDesign[]>;

/** The hit size (a ratio to the art's radius) that gives a part its old radius, or none. */
function hitOf(part: TankPart): number | undefined {
  const art = partRadius(part.type);
  if (part.radius === art) return undefined;
  return Math.round((part.radius / art) * HIT_UNIT) / HIT_UNIT;
}

/** The decoded parts must be the old ones: same types, twin links, hit circles; numbers rounded. */
function checkSame(tank: TankDesign, code: string) {
  const build = decodeBuildCode(code, BUILT_IN_MIN_HIT);
  const back = designPartsFromBuild(build, BUILT_IN_MIN_HIT);
  const fail = (what: string, index: number) => {
    throw new Error(`${tank.id}: part ${index} comes back with another ${what}.`);
  };
  if (back.length !== tank.parts.length) throw new Error(`${tank.id}: the part count changed.`);
  const marks = marksOfDesign(tank.avatar);
  if (build.enemy !== marks.enemy || build.player !== marks.player)
    throw new Error(`${tank.id}: the marks of the code are not the tank's.`);
  const keys = tank.parts.map((part) => part.key);
  tank.parts.forEach((old, index) => {
    const now = back[index];
    if (now.type !== old.type) fail('type', index);
    if (now.radius !== old.radius) fail('hit circle', index);
    const twin = old.twin === '' ? '' : `part-${keys.indexOf(old.twin)}`;
    if (now.twin !== twin) fail('twin', index);
    if (Math.abs(now.x - old.x) > 0.005 || Math.abs(now.y - old.y) > 0.005) fail('place', index);
    if (Math.abs(now.scale - old.scale) > 0.00005) fail('scale', index);
    // Half a rotation unit (0.01°) is the most that rounding moves it.
    if (Math.abs(now.rotation - old.rotation) > 0.005 + 1e-9) fail('rotation', index);
  });
}

export function convertBuiltInTank(tank: TankDesign): BuiltInTankEntry {
  const parts = tank.parts.map((part) => {
    const hit = hitOf(part);
    return hit === undefined ? part : { ...part, hit };
  });
  const build = canonicalBuild(parts, marksOfDesign(tank.avatar), BUILT_IN_MIN_HIT);
  const code = encodeBuildCode(build, BUILT_IN_MIN_HIT);
  checkSame(tank, code);
  return {
    id: tank.id,
    name: tank.name,
    author: tank.author,
    avatar: tank.avatar,
    classId: tank.classId,
    life: tank.life,
    reward: tank.reward,
    speed: tank.speed,
    difficulty: tank.difficulty,
    code,
  };
}

export function convertBuiltInTanks(old: OldFile): BuiltInTankFile {
  return {
    avatar_defaults: old.avatar_defaults.map(convertBuiltInTank),
    enemy_tanks: old.enemy_tanks.map(convertBuiltInTank),
    bosses: old.bosses.map(convertBuiltInTank),
  };
}

if (import.meta.main) {
  const file = new URL('../../src/game/data/tanks.json', import.meta.url);
  const old = JSON.parse(readFileSync(file, 'utf8')) as OldFile;
  if (!old.avatar_defaults.every((tank) => Array.isArray(tank.parts)))
    throw new Error('tanks.json is already converted: its tanks hold no parts.');
  writeFileSync(file, JSON.stringify(convertBuiltInTanks(old)));
}
