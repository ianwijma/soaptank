import type { PartDefinition } from './types';

/**
 * What the editor's right dock tells about a part (decision 158): its damage, its description and
 * what it adds to the build's complexity. The texts are the game data's own (`parts.json`: the
 * `damageText`, `summary` and `flavor` the old creator showed on a hover); nothing is made up here.
 */
export interface PartDetails {
  /**
   * The part's damage or special line, split at the first colon as the data writes it
   * ("Damage: 3 per bullet", "Special: Pushes enemies away", "Area Damage: 25"), or none. A line
   * without a colon is a "Damage" line.
   */
  damage: { label: string; value: string } | null;
  /** What the part does, in a line; some parts have none and show only their story. */
  summary: string | null;
  /** The part's story. */
  flavor: string | null;
  /** What the part adds to the complexity ("Adds 2 BP"). */
  complexity: string;
}

const text = (value: string) => value.trim() || null;

function damageLine(value: string): PartDetails['damage'] {
  const line = text(value);
  if (!line) return null;
  const colon = line.indexOf(':');
  if (colon <= 0) return { label: 'Damage', value: line };
  return { label: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() || line };
}

export function partDetails(
  part: Pick<PartDefinition, 'damageText' | 'summary' | 'flavor' | 'bp'>,
): PartDetails {
  return {
    damage: damageLine(part.damageText),
    summary: text(part.summary),
    flavor: text(part.flavor),
    complexity: part.bp > 0 ? `Adds ${part.bp} BP` : 'Adds nothing',
  };
}
