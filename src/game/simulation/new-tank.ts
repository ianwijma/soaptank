import type { TankDesign } from '../core/types';
import { STARTER } from '../data/catalog';
import { EMPTY_ENEMY_FIELDS } from './design-stats';

/**
 * The empty design the menu's "Enemy tank creator" opens. Its author is the name of the profile
 * slot the player is on (decision 157); a tank that is already stored keeps the author it has.
 * With no name to give (no profile yet) the starter's own author stays.
 */
export function newEnemyTank(profileName: string | undefined): TankDesign {
  return {
    ...STARTER,
    id: 'new',
    name: 'My Enemy Tank',
    author: profileName?.trim() || STARTER.author,
    avatar: false,
    ...EMPTY_ENEMY_FIELDS,
    parts: [],
  };
}
