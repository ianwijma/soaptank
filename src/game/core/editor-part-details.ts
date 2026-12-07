import type { PartDefinition } from './types';

/**
 * What the editor's right dock tells about a part (decision 158): its damage, its description and
 * what it adds to the build's complexity. The texts are the game data's own (`parts.json`: the
 * `damageText`, `summary` and `flavor` the old creator showed on a hover); nothing is made up here.
 */
export interface PartDetails {
  /** The part's damage or special line as the data has it ("Damage: 3 per bullet"), or none. */
  damage: string | null;
  /** What the part does, in a line; some parts have none and show only their story. */
  summary: string | null;
  /** The part's story. */
  flavor: string | null;
  /** What the part adds to the complexity ("Adds 2 BP"). */
  complexity: string;
}

const text = (value: string) => value.trim() || null;

export function partDetails(
  part: Pick<PartDefinition, 'damageText' | 'summary' | 'flavor' | 'bp'>,
) {
  const details: PartDetails = {
    damage: text(part.damageText),
    summary: text(part.summary),
    flavor: text(part.flavor),
    complexity: part.bp > 0 ? `Adds ${part.bp} BP` : 'Adds nothing',
  };
  return details;
}
