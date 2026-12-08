import type { TankDesign } from './types';

/**
 * The tanks other than the one being edited: a quick-play run started from the editor (workstream F,
 * row F7) holds the edited tank as it is in the editor, so a tank with its id (the library's saved
 * copy, or a subscribed tank it was made from) gives way to it for that one run. With no edited
 * tank the list is returned as it is, the same array.
 */
export function withoutEditedTank(
  tanks: readonly TankDesign[],
  edited: TankDesign | null,
): readonly TankDesign[] {
  return edited ? tanks.filter((tank) => tank.id !== edited.id) : tanks;
}

/** The tanks of that run: the tank being edited, not yet saved, first, then the others. */
export function withEditedTank(
  library: readonly TankDesign[],
  edited: TankDesign | null,
): readonly TankDesign[] {
  return edited ? [edited, ...withoutEditedTank(library, edited)] : library;
}
