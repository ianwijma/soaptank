import type { TankPart } from '../core/types';
import { partById } from '../data/catalog';
import { type MirrorMode, groupKeys, groupMode } from './editor-mirror';
import type { PartSelection } from './editor-selection';
import { type TransformReadout, transformReadout } from './editor-transform';

/**
 * What the right dock and the mirror dock show for the selection (spec rows E12, E13), and the
 * keys they act with. Pure: no DOM. A selection holds whole mirror groups: the part that was
 * clicked leads, the rest of its group follows as faded copies.
 */

/** The leading part of each selected group, once each, in selection order. */
export function selectionLeaders(parts: readonly TankPart[], selection: PartSelection): string[] {
  const list = [...parts],
    known = new Set(list.map((p) => p.key)),
    seen = new Set<string>(),
    leaders: string[] = [];
  for (const key of selection.keys) {
    if (seen.has(key) || !known.has(key)) continue;
    const members = groupKeys(list, key);
    members.forEach((k) => seen.add(k));
    const inGroup = new Set(members),
      chosen = selection.keys.filter((k) => inGroup.has(k));
    leaders.push(chosen.find((k) => !selection.ghosts.includes(k)) ?? chosen[0]);
  }
  return leaders;
}

/** The selection with every group whole: each leader, then the rest of its group as copies. */
export function wholeGroups(parts: readonly TankPart[], leaders: readonly string[]): PartSelection {
  const list = [...parts],
    keys: string[] = [],
    ghosts: string[] = [];
  for (const leader of leaders) {
    if (!list.some((p) => p.key === leader)) continue;
    const members = groupKeys(list, leader);
    keys.push(leader, ...members.slice(1));
    ghosts.push(...members.slice(1));
  }
  return { keys, ghosts };
}

/**
 * The selection as the parts stand now: without keys that are no longer parts (after an undo, a
 * delete or a load) and with every selected group whole, so a copy that an undo has brought back
 * is selected with its group. The same object when nothing needs to change.
 */
export function liveSelection(parts: readonly TankPart[], selection: PartSelection): PartSelection {
  const list = [...parts],
    known = new Set(list.map((p) => p.key)),
    keys = selection.keys.filter((k) => known.has(k)),
    present =
      keys.length === selection.keys.length
        ? selection
        : { keys, ghosts: selection.ghosts.filter((k) => keys.includes(k)) };
  const whole = keys.every((k) => groupKeys(list, k).every((member) => keys.includes(member)));
  return whole ? present : wholeGroups(list, selectionLeaders(list, present));
}

/** The mirror mode of the selection: the mode all its groups have, or `mixed`. */
export function selectionMirrorMode(
  parts: readonly TankPart[],
  selection: PartSelection,
): MirrorMode | 'mixed' | undefined {
  const list = [...parts],
    modes = new Set(selectionLeaders(list, selection).map((key) => groupMode(list, key)));
  return modes.size === 0 ? undefined : modes.size === 1 ? [...modes][0] : 'mixed';
}

export interface SelectionSummary {
  /** Selected parts, copies included. */
  parts: number;
  /** Selected mirror groups. */
  groups: number;
  /** Together, over all selected parts. */
  gp: number;
  bp: number;
  /** One group selected: the part it is made of. */
  one?: { type: number; name: string; tier: number; copies: number };
  readout: TransformReadout;
  /** Some selected part fails its placement. */
  invalid: boolean;
}

/** Everything the right dock reads; undefined when nothing is selected. */
export function selectionSummary(
  parts: readonly TankPart[],
  selection: PartSelection,
  invalid: ReadonlySet<string>,
): SelectionSummary | undefined {
  const list = [...parts],
    readout = transformReadout(list, selection);
  if (!readout) return undefined;
  const leaders = selectionLeaders(list, selection),
    members = new Set(leaders.flatMap((key) => groupKeys(list, key))),
    chosen = list.filter((p) => members.has(p.key)),
    cost = (read: 'gp' | 'bp') => chosen.reduce((n, p) => n + (partById(p.type)?.[read] ?? 0), 0),
    lead = list.find((p) => p.key === leaders[0]),
    definition = lead ? partById(lead.type) : undefined;
  return {
    parts: readout.parts,
    groups: readout.groups,
    gp: cost('gp'),
    bp: cost('bp'),
    one:
      readout.groups === 1 && lead
        ? {
            type: lead.type,
            name: definition?.name ?? `Part ${lead.type}`,
            tier: definition?.classCost ?? 1,
            copies: readout.parts - 1,
          }
        : undefined,
    readout,
    invalid: chosen.some((p) => invalid.has(p.key)),
  };
}
