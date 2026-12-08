import type { TankDesign } from './types';
/**
 * The save/exit click checks the broad catalog category, before opening the dialog. Share holds
 * a build to the same and says so in its own words, and so does the new editor's test in the arena
 * and its Play (quick play, row F7).
 */
export function creatorSavePrerequisite(
  design: Pick<TankDesign, 'avatar' | 'parts'>,
  use: 'save' | 'share' | 'test' | 'play' = 'save',
) {
  if (design.avatar && !design.parts.some((p) => Math.floor(p.type / 1000) > 1))
    return `You must have at least 1 weapon to ${use} an Avatar tank`;
  if (!design.parts.some((p) => Math.floor(p.type / 1000) <= 1))
    return `You must have at least 1 bubble to ${use} a tank`;
  return null;
}
/** Guest profile name; saved tank authors do not replace the profile name. */
export const CREATOR_AUTHOR = 'Soap Tank';
