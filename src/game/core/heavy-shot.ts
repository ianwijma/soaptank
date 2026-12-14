import { WEAPONS } from '../data/weapons';
import type { Projectile } from './types';

/** The size of a heavy shell's weapon (radius 5). */
const HEAVY_SIZE = 2.5;

/** The pierce shot that is heavy too: Dewdrop Siege (3008, size 4). */
const HEAVY_PIERCE_WEAPON = 3008;

/**
 * Weapons that fire a heavy shot: the plain shells of size 2.5 (2002, 2014, 4016) and the size-4
 * pierce shot. A turret, the apocalypse, a cluster or singularity orb is big but never heavy.
 */
const HEAVY_WEAPONS: ReadonlyMap<number, Projectile['kind']> = new Map([
  ...Object.entries(WEAPONS)
    .filter(([, spec]) => (spec.kind ?? 'shell') === 'shell' && spec.size === HEAVY_SIZE)
    .map(([id]) => [Number(id), 'shell'] as const),
  [HEAVY_PIERCE_WEAPON, 'pierce'] as const,
]);

/**
 * Whether this shot was fired by a heavy weapon. Judged by the weapon (`partType`, set when the
 * shot is fired) and the kind it still has, not by its radius: the shots a cluster barrage spawns
 * keep their parent's `partType` but are seekers. The one rule behind the heavy burst (sim) and the
 * heavy drop (render).
 */
export function isHeavyShot(b: Pick<Projectile, 'partType' | 'kind'>): boolean {
  return b.partType !== undefined && HEAVY_WEAPONS.get(b.partType) === b.kind;
}
