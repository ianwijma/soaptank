import type { TankDesign } from '../../src/game/core/types';
import { AVATARS, ENEMIES, STARTER } from '../../src/game/data/catalog';
import { avatarLibraryTier, defaultUpgradeTank } from '../../src/game/core/upgrade-offers';

/** A built-in avatar, by name. */
export function avatar(name: string): TankDesign {
  const found = AVATARS.find((tank) => tank.name === name);
  if (!found) throw new Error(`No built-in avatar called ${name}`);
  return found;
}

/** A built-in enemy tank, by name. */
export function enemy(name: string): TankDesign {
  const found = ENEMIES.find((tank) => tank.name === name);
  if (!found) throw new Error(`No built-in enemy called ${name}`);
  return found;
}

/**
 * A new design made of a built-in one: another id and name, some part types swapped for others
 * (`swap`), parts of the new types added on the spot of the last part (`add`) and some numbers
 * changed (stored on the design only: an enemy's life, reward and speed in play come from its
 * parts). It has no `sourceCode`, because it was not made in the creator, so the roster knows
 * it by its id, name, numbers and parts.
 */
export function variant(
  base: TankDesign,
  id: string,
  name: string,
  changes: Partial<Pick<TankDesign, 'life' | 'reward' | 'speed' | 'avatar'>> & {
    swap?: Record<number, number>;
    add?: number[];
  } = {},
): TankDesign {
  const { sourceCode: _code, ...rest } = base;
  const { swap = {}, add = [], ...numbers } = changes;
  const parts = base.parts.map((part) => ({ ...part, type: swap[part.type] ?? part.type }));
  for (const type of add)
    parts.push({ ...parts[parts.length - 1], key: `${parts.length + 1}_mc`, twin: '', type });
  return { ...rest, ...numbers, id, name, author: 'Soap Tank tests', parts };
}

/** The built-in avatar that the default offers give for a class at a level, if there is one. */
export const defaultAvatar = (classId: number, level: number) =>
  defaultUpgradeTank(AVATARS, classId, level) ?? undefined;
const offered = defaultAvatar;

/**
 * The starting progression of a run in which `top` is the avatar at its level: the starter, then
 * for each level below it the built-in avatar of the class nearest to its own, then `top`. A
 * tank that is not built-in is level 1.
 */
export function historyTo(
  top: TankDesign,
  level = AVATARS.includes(top) ? avatarLibraryTier(top) : 1,
): TankDesign[] {
  const history = [STARTER];
  for (let at = 1; at < level; at++) {
    let best: TankDesign | undefined;
    for (let classId = 1; classId <= 6; classId++) {
      const tank = offered(classId, at);
      if (tank && (!best || Math.abs(classId - top.classId) < Math.abs(best.classId - top.classId)))
        best = tank;
    }
    if (!best) throw new Error(`No built-in avatar for level ${at}`);
    history.push(best);
  }
  if (level >= 1) history.push(top);
  return history;
}
