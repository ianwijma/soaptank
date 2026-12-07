import { isBuildCode } from './tank-code-v2';
import type { TankDesign } from './types';

/**
 * Roster lookup compares the imported data, never a tank's ID alone. A new code carries no header,
 * so a tank made from one is known by its ID and its code: a pasted copy of a built-in tank (its
 * ID is made from the build, never the built-in's) is not that built-in tank in the wave counts,
 * while the same code pasted twice is one tank.
 */
export function tankRosterIdentity(design: TankDesign): string {
  if (typeof design.sourceCode === 'string')
    return isBuildCode(design.sourceCode) ? `${design.id}:${design.sourceCode}` : design.sourceCode;
  // JSON designs have no encoded source code. Use every serialized design/part field,
  // preserving part order while ignoring JavaScript object property insertion order.
  return JSON.stringify([
    design.id,
    design.name,
    design.author,
    design.avatar,
    design.classId,
    design.life,
    design.reward,
    design.speed,
    design.difficulty,
    design.parts.map((part) => [
      part.key,
      part.type,
      part.twin,
      part.x,
      part.y,
      part.rotation,
      part.scale,
      part.radius,
      // Only when there is one, so a tank without a hit size keeps its identity.
      ...(part.hit === undefined ? [] : [part.hit]),
    ]),
  ]);
}
