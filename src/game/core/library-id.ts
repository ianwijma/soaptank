import type { Profile } from './types';

/**
 * The one source of a library tank's id (decision 218). Every tank that becomes the player's own,
 * whatever it came from (a copy of a workshop tank, a code, a file, a kept tank, an account tank, a
 * saved editor), is given the id this returns, never the id it came with: another player's code
 * carries ids from their library, which start at the same number as every player's, so a foreign id
 * could equal the id of one of the player's own tanks.
 *
 * The id is the profile's counter, and the counter moves past it. An id some tank of the library
 * already has is skipped, so a library that holds an old import with a clashing id (these are not
 * migrated) still never gets two tanks of one id.
 */
export function takeLibraryId(profile: Pick<Profile, 'tanks' | 'nextTankId'>): {
  id: string;
  nextTankId: number;
} {
  let n = profile.nextTankId;
  while (profile.tanks.some((tank) => tank.id === `L${n}`)) n += 1;
  return { id: `L${n}`, nextTankId: n + 1 };
}
