import type { TankDesign } from './types';

/**
 * The tanks a quick-play run started from the editor holds (workstream F, row F7): the tank being
 * edited, as it is in the editor and not yet saved, comes first, and a library tank with the same id
 * (the saved copy of what is being edited) gives way to it for that one run. With no edited tank
 * the library is returned as it is, the same array.
 */
export function withEditedTank(
  library: readonly TankDesign[],
  edited: TankDesign | null,
): readonly TankDesign[] {
  if (!edited) return library;
  return [edited, ...library.filter((tank) => tank.id !== edited.id)];
}
