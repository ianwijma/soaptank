import {
  buildIdentity,
  canonicalBuild,
  designPartsFromBuild,
  marksOfDesign,
  type TankBuild,
} from '../core/tank-build';
import { decodeBuildCode, encodeBuildCode, isBuildCode } from '../core/tank-code-v2';
import type { TankDesign } from '../core/types';
import { normalizeDesign } from '../simulation/design-stats';
import type { TankCodeFormat } from './tank-code-format';

/**
 * The new full tank code, format version 2, as a `TankCodeFormat`: it is the format the game
 * writes. A code holds one build and nothing beside it (no name, author or id), so a design read
 * from it gets placeholders for those until the player names it.
 */
export const IMPORTED_TANK_NAME = 'Imported tank';
export const IMPORTED_TANK_AUTHOR = 'Unknown author';

/** `ST` and a digit: any version of the new family, so a newer version gets its own message. */
const recognises = (code: string) => /^ST\d/.test(code);

/**
 * The design a build is. The two marks of a build become the one role a design holds: a build
 * usable by the player is a player tank (also when it is usable as an enemy), any other an enemy.
 * The id is made from the build's identity, so the same build always has the same id, and none of
 * them clashes with a built-in tank's id or a library id (`L<number>`). Tier, life, reward, speed
 * and difficulty are the numbers the build decides.
 */
export function designFromBuild(build: TankBuild, code = encodeBuildCode(build)): TankDesign {
  return normalizeDesign({
    sourceCode: code,
    id: `C${buildIdentity(build).slice(0, 12)}`,
    name: IMPORTED_TANK_NAME,
    author: IMPORTED_TANK_AUTHOR,
    avatar: build.player,
    classId: 1,
    life: 1,
    reward: 0,
    speed: 1,
    difficulty: 0,
    parts: designPartsFromBuild(build),
  });
}

/** The build a design holds, for its role. Throws the build's own message when it is refused. */
export function buildOfDesign(design: TankDesign): TankBuild {
  return canonicalBuild(design.parts, marksOfDesign(design.avatar));
}

async function decode(code: string): Promise<TankDesign> {
  return designFromBuild(decodeBuildCode(code.trim()), code.trim());
}
/**
 * A tank made from a code that marked it for both roles keeps both marks, as long as its parts and
 * its role are still those of the code. A design holds one role, so a changed tank falls back to it.
 */
function marksKept(tank: TankDesign, build: TankBuild): TankBuild {
  if (!tank.sourceCode || !isBuildCode(tank.sourceCode)) return build;
  try {
    const original = decodeBuildCode(tank.sourceCode);
    if (original.player !== tank.avatar) return build;
    if (JSON.stringify(original.parts) !== JSON.stringify(build.parts)) return build;
    return original;
  } catch {
    return build;
  }
}
async function encode(tank: TankDesign): Promise<string> {
  return encodeBuildCode(marksKept(tank, buildOfDesign(tank)));
}

/** The new code, version 2. */
export const buildTankCode: TankCodeFormat = { version: 2, recognises, decode, encode };
