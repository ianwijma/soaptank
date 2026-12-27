import { CLASS_ARMOR, CLASS_SPEED } from './constants';
import type { TankDesign } from './types';
import { partById } from '../data/catalog';

/** The weapons of one kind, each type once, in the order of the parts list. */
export type TankWeapons = readonly { type: number; count: number; name: string }[];

/** The weapons whose part number is in this thousand: 2 primary, 3 secondary, 5 passive. */
export function tankWeapons(tank: Pick<TankDesign, 'parts'>, category: 2 | 3 | 5): TankWeapons {
  const counts = new Map<number, number>();
  for (const { type } of tank.parts)
    if (Math.floor(type / 1000) === category) counts.set(type, (counts.get(type) ?? 0) + 1);
  return [...counts]
    .sort(([a], [b]) => a - b)
    .map(([type, count]) => {
      const part = partById(type);
      return {
        type,
        count,
        name: (count === 1 ? part?.name : part?.pluralName) ?? String(type),
      };
    });
}

/** What "My tank" tells of a tank: its tier's speed and armor, not its life at the moment. */
export function tankFacts(tank: TankDesign) {
  const index = tank.classId - 1;
  return {
    tier: String(tank.classId),
    speed: String(CLASS_SPEED[index]),
    armor: `${Math.round(CLASS_ARMOR[index] * 100)}%`,
    primary: tankWeapons(tank, 2),
    secondary: tankWeapons(tank, 3),
    passive: tankWeapons(tank, 5),
  };
}
