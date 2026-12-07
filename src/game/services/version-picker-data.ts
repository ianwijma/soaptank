import type { WorkshopTank } from '../core/workshop-api';
import { WorkshopError, workshop, type WorkshopClient } from './workshop-client';

/**
 * What the version picker asks of the workshop when it opens (plan, workstream G, "Library"): the
 * tank, which says every version it has and the newest one's code, then each other version's
 * code, a few at a time, newest first, so the left of the table fills first. The picker is the one
 * place the game asks for versions; a tank held for good draws and plays with no server.
 */

/** How many versions are asked at once. */
export const PICKER_PARALLEL = 3;

/** Why the table could not be filled in full (shown under the table). */
export const PICKER_OFFLINE =
  'The workshop cannot be reached now, so only the version you have is shown. Try again when you are online.';
export const PICKER_GONE =
  'The workshop no longer has this tank (it was removed), so only the version you have is shown.';
export const PICKER_PARTIAL =
  'Some versions could not be loaded now. Close this and open it again to retry.';

export interface PickerLoad {
  /** The tank as the workshop gave it, with its list of versions. */
  onTank: (tank: WorkshopTank) => void;
  /** One version arrived: the tank at that version. */
  onVersion: (tank: WorkshopTank) => void;
  /** Ends the work when it answers true (the picker closed). */
  cancelled: () => boolean;
}

/**
 * Loads the versions of a tank. Answers null when all of them loaded, or the sentence to show when
 * the workshop could not be reached (`PICKER_OFFLINE`) or some versions are missing (`PICKER_PARTIAL`).
 * It never throws.
 */
export async function loadPickerVersions(
  id: string,
  load: PickerLoad,
  client: () => WorkshopClient = workshop,
): Promise<string | null> {
  let latest: WorkshopTank;
  try {
    latest = await client().tank(id);
  } catch (error) {
    // A tank the workshop no longer has is told apart from a workshop that cannot be reached.
    return error instanceof WorkshopError && error.kind === 'not-found'
      ? PICKER_GONE
      : PICKER_OFFLINE;
  }
  if (load.cancelled()) return null;
  load.onTank(latest);
  load.onVersion(latest);
  const wanted = latest.versions
    .map((v) => v.version)
    // The version held is asked for too: picking another and then back needs the tank at it.
    .filter((version) => version !== latest.version.version)
    .sort((a, b) => b - a);
  let missing = false;
  const queue = [...wanted];
  const worker = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      if (load.cancelled()) return;
      try {
        const tank = await client().tank(id, next);
        if (!load.cancelled()) load.onVersion(tank);
      } catch {
        // A version that does not come (gone, or the workshop stopped answering) is a gap.
        missing = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PICKER_PARALLEL, queue.length) }, worker));
  return missing && !load.cancelled() ? PICKER_PARTIAL : null;
}
