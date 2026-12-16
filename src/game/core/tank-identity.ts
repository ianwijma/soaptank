import { codeIdentity, partsIdentity, rolesName, rolesOf } from './published';
import { decodeBuildCode, isBuildCode } from './tank-code-v2';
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

/**
 * The one identity for "the same tank held twice" (docs/decisions.md 179): its roles and its
 * parts, never its name, id or author. Undefined when the parts cannot be made into a build: such
 * a tank is never merged with another. (Not the roster identity above, which includes the id.)
 */
export function tankIdentity(
  tank: Pick<TankDesign, 'avatar' | 'sourceCode' | 'parts'>,
): string | undefined {
  const parts = partsIdentity(tank);
  return parts === undefined ? undefined : `${rolesOf(tank)}|${parts}`;
}

/**
 * The same identity for a tank held as a code (a subscription): equal to `tankIdentity` of the
 * design `subscriptionDesign` makes from it. Undefined for a code that cannot be read.
 */
export function codeTankIdentity(code: string): string | undefined {
  try {
    const parts = codeIdentity(code);
    return parts === undefined ? undefined : `${rolesName(decodeBuildCode(code))}|${parts}`;
  } catch {
    return undefined;
  }
}

/** The items with the first of each identity kept; an item with no identity is always kept. */
export function uniqueTanks<T>(
  items: readonly T[],
  identity: (item: T) => string | undefined,
): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = identity(item);
    if (id === undefined) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
