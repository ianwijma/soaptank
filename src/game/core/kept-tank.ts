import { partsIdentity } from './published';
import type { KeptMark, TankDesign } from './types';

/**
 * A tank kept from a removed workshop tank (decisions 199, 208, 209 and 210; plan, "Limits of
 * removal"). Pure: the mark it carries, the rule that withholds Publish, and the words of the note.
 */

/** Longest name list in the note: after this many the rest are counted (as the old note did). */
const NOTE_NAMES = 3;

/**
 * The mark of the own tank a removed workshop tank became: its maker (the publisher's handle as the
 * card showed it) and the build it was kept with. Undefined when the build cannot be identified
 * (a tank whose parts cannot be made into a build is not one the game keeps).
 */
export function keptMarkOf(tank: TankDesign): KeptMark | undefined {
  const build = partsIdentity(tank);
  // A maker is never empty and at most as long as the server keeps (a stored mark must stay valid).
  return build === undefined
    ? undefined
    : { maker: tank.author.slice(0, 100).trim() || 'deleted user', build };
}

/**
 * The tank with its mark (an own tank made from a removed workshop tank). A kept tank is no remix:
 * it gets no remix mark (`docs/v2-plan.md`, "Limits of removal"), so one the copy carried is dropped.
 */
export function withKeptMark(tank: TankDesign): TankDesign {
  const { remixOf: _mark, ...rest } = tank;
  const plain = tank.remixOf === undefined ? tank : rest;
  const keptFrom = keptMarkOf(plain);
  return keptFrom ? { ...plain, keptFrom } : plain;
}

/** What the Publish button says while the build is the one the tank was kept with. */
export const KEPT_PUBLISH_REASON =
  'This tank was kept from a removed workshop tank. Change its build to publish it.';

/**
 * Why Publish is withheld for this tank, or null when it may be offered (decision 210): the tank
 * carries the kept mark and its build is still the one it was kept with. Only the build counts: a
 * change of the roles only, or a rename, is no change of the build (`partsIdentity` ignores both).
 * A tank whose build cannot be identified is not held back by the mark.
 */
export function keptPublishBlock(
  tank: Pick<TankDesign, 'parts'> & Partial<TankDesign>,
): string | null {
  if (!tank.keptFrom) return null;
  const now = partsIdentity(tank);
  return now !== undefined && now === tank.keptFrom.build ? KEPT_PUBLISH_REASON : null;
}

/**
 * The one-time note when removed tanks became the player's own (decision 209), in the style the
 * game used for the "dropped" note before decision 199: one tank by name, several as a count with
 * the first names. Empty for none.
 */
export function keptNotice(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1)
    return `${names[0]} was removed from the workshop. It stays in your library as your own tank.`;
  const shown = names.slice(0, NOTE_NAMES).join(', ');
  const more = names.length > NOTE_NAMES ? ` and ${names.length - NOTE_NAMES} more` : '';
  return `${names.length} tanks were removed from the workshop. They stay in your library as your own tanks: ${shown}${more}.`;
}
