/**
 * Whether the menu has a run to continue (plan, workstream C), and what a new run may write its
 * saves with. A save is replaced only by New game after its confirm, and by the restart that
 * Continue makes of a save of another version. Nothing here throws.
 */
import type { Checkpoint } from '../simulation/checkpoint';
import { restoreCheckpoint } from '../simulation/checkpoint-restore';
import { slotExpectation } from './profile-slots';
import { runSaves, type RunSaves } from './run-saves';

export type SavedRun =
  /** The slot holds no run save: a new run may save into it. */
  | { status: 'none' }
  /** There is a damaged save: only New game replaces it. */
  | { status: 'unusable' }
  /**
   * There is a save of another save-format version: it no longer matches (plan, workstream C,
   * "After a game update"). Continue restarts the run from the profile's progression and replaces
   * it; New game replaces it too.
   */
  | { status: 'outdated' }
  /** The store did not say, or the slot holds another profile now: nothing is offered or written. */
  | { status: 'keep' }
  | { status: 'continue'; checkpoint: Checkpoint };

/** Whether the profile slot still holds the profile: another tab can have replaced it. */
export function slotHolds(slot: number, profileId: string) {
  const held = slotExpectation(slot);
  return held?.state === 'ok' && held.id === profileId;
}

type Verdict = 'continue' | 'foreign' | 'does-not-match' | 'unreadable';

/** What a stored record is to the profile. */
function judge(record: unknown, profileId: string): Verdict {
  const save = record as { profileId?: unknown; checkpoint?: unknown } | null;
  if (typeof save?.profileId !== 'string') return 'unreadable';
  if (save.profileId !== profileId) return 'foreign';
  // Restoring it is the only sure answer that Continue will work.
  const result = restoreCheckpoint(save.checkpoint);
  if (result.ok) return 'continue';
  return result.reason === 'does-not-match' ? 'does-not-match' : 'unreadable';
}

/**
 * The run to continue in the slot, for the profile. A save of another profile is removed, while
 * the slot still holds this profile. An unreadable current checkpoint gives way to the backup. A
 * save of another save-format version is no run to continue and is left as it is, also when it is
 * the backup that has it.
 */
export async function findSavedRun(
  slot: number,
  profileId: string,
  {
    saves = runSaves,
    holds = slotHolds,
  }: { saves?: Pick<RunSaves, 'read' | 'remove'>; holds?: typeof slotHolds } = {},
): Promise<SavedRun> {
  let unusable = false;
  for (const from of [undefined, 'backup'] as const) {
    const read = await saves.read(slot, from);
    if (read.status === 'none') break;
    if (read.status === 'failed') return { status: 'keep' };
    if (read.status === 'unreadable') {
      unusable = true;
      break;
    }
    const verdict = judge(read.checkpoint, profileId);
    if (verdict === 'continue') {
      const { checkpoint } = read.checkpoint as { checkpoint: Checkpoint };
      return { status: 'continue', checkpoint };
    }
    if (verdict === 'foreign') {
      // A stale tab must not remove the save of the profile that has the slot now.
      if (!holds(slot, profileId)) return { status: 'keep' };
      saves.remove(slot);
      return { status: 'none' };
    }
    if (verdict === 'does-not-match') return { status: 'outdated' };
    unusable = true;
    // Only an unreadable current checkpoint has another one behind it.
    if (read.source === 'backup') break;
  }
  return { status: unusable ? 'unusable' : 'none' };
}

/**
 * What a run started from the menu writes its saves with, or null for a run that saves nothing.
 * After New game (`replace`) the old save is removed first. Otherwise its writes reach the slot
 * only once `answer` has said that the slot holds no save, however late that is. `onSkip` is told
 * when the run is not saved, so that the player can be told.
 */
export function savesForNewRun(
  slot: number,
  profileId: string,
  {
    replace,
    answer,
    saves = runSaves,
    holds = slotHolds,
    onSkip = () => {},
  }: {
    replace: boolean;
    answer: Promise<SavedRun>;
    saves?: RunSaves;
    holds?: typeof slotHolds;
    onSkip?: () => void;
  },
): RunSaves | null {
  if (replace) {
    if (!holds(slot, profileId)) {
      onSkip();
      return null;
    }
    // Before the new run's first save, so no older checkpoint stays behind it.
    saves.remove(slot);
    return saves;
  }
  const whenFree = (write: RunSaves['write']): RunSaves['write'] => {
    return (index, save) =>
      void answer.then((found) => {
        if (found.status === 'none') write(index, save);
        else onSkip();
      });
  };
  return { ...saves, write: whenFree(saves.write), writeNow: whenFree(saves.writeNow) };
}
