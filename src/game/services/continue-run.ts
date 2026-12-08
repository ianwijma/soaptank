/**
 * Whether the menu has a run to continue (plan, workstream C), and what a new run may write its
 * saves with. A save is replaced only by New game after its confirm, and by the restart that
 * Continue makes of a save of an older version. Nothing here throws.
 */
import {
  carryWeeklyPack,
  SOURCE_MIXES,
  validEnemySources,
  type EnemySources,
} from '../core/enemy-sources';
import { CHECKPOINT_VERSION, type Checkpoint } from '../simulation/checkpoint';
import { restoreCheckpoint } from '../simulation/checkpoint-restore';
import { slotExpectation } from './profile-slots';
import { runSaves, type RunSaves } from './run-saves';

export type SavedRun =
  /** The slot holds no run save: a new run may save into it. */
  | { status: 'none' }
  /** There is a damaged save: only New game replaces it. */
  | { status: 'unusable' }
  /**
   * There is a save of an older save-format version: it no longer matches (plan, workstream C,
   * "After a game update"). Continue restarts the run from the profile's progression and replaces
   * it; New game replaces it too. `localSources`: the saved run had the player's enemy tanks.
   * `enemySources`: the sources it had chosen, when it names any (decision 161): the restart keeps
   * them all.
   */
  | { status: 'outdated'; localSources: boolean; enemySources?: EnemySources }
  /** There is a save of a newer version of the game: only New game replaces it. */
  | { status: 'newer' }
  /** The save is of a newer version, and its backup is not: it can be played, not saved over. */
  | { status: 'older-backup'; checkpoint: Checkpoint }
  /** The store did not say, or the slot holds another profile now: nothing is offered or written. */
  | { status: 'keep' }
  | { status: 'continue'; checkpoint: Checkpoint };

/** Whether the profile slot still holds the profile: another tab can have replaced it. */
export function slotHolds(slot: number, profileId: string) {
  const held = slotExpectation(slot);
  return held?.state === 'ok' && held.id === profileId;
}

type Verdict = 'continue' | 'foreign' | 'older' | 'newer' | 'unreadable';

/** What a stored record is to the profile. */
function judge(record: unknown, profileId: string): Verdict {
  const save = record as { profileId?: unknown; checkpoint?: unknown } | null;
  if (typeof save?.profileId !== 'string') return 'unreadable';
  if (save.profileId !== profileId) return 'foreign';
  // Restoring it is the only sure answer that Continue will work.
  const result = restoreCheckpoint(save.checkpoint);
  if (result.ok) return 'continue';
  if (result.reason !== 'does-not-match') return 'unreadable';
  const { version } = save.checkpoint as { version: number };
  return version > CHECKPOINT_VERSION ? 'newer' : 'older';
}

/**
 * The enemy sources an old save had chosen (decision 161), read as a stored choice is: a save that
 * names no source, or whose mix is not one known today, gives none here, and the restart falls back
 * to what `hadLocalSources` says.
 */
function savedEnemySources(record: unknown): EnemySources | null {
  const { checkpoint } = record as { checkpoint?: { enemySources?: unknown } };
  const stored = checkpoint?.enemySources as { mix?: unknown; sources?: unknown } | undefined;
  if (!stored || typeof stored !== 'object' || !Array.isArray(stored.sources)) return null;
  if (!SOURCE_MIXES.some((mix) => mix === stored.mix)) return null;
  // A save from before the weekly pack was a source of its own (decision 176) restarts with the
  // pack on too when it had the subscribed tanks on, so the restarted run fights the same tanks.
  const choice = carryWeeklyPack(validEnemySources(stored));
  return choice.sources.length > 0 ? choice : null;
}

/**
 * Whether a save of an older version says its run had the player's enemy tanks. Only this is read
 * from it; a save that does not say so in the way known today counts as without them.
 */
function hadLocalSources(record: unknown) {
  const { checkpoint } = record as { checkpoint?: { enemySources?: { localTanks?: unknown } } };
  const tanks = checkpoint?.enemySources?.localTanks;
  return Array.isArray(tanks) && tanks.length > 0;
}

/**
 * The run to continue in the slot, for the profile. A save of another profile is removed, while
 * the slot still holds this profile. A damaged current checkpoint gives way to a backup that can
 * be continued, and otherwise the save is damaged, whatever the backup is. A save of an older
 * version is `outdated`. Of a save of a newer version only a backup this game can read is played.
 */
export async function findSavedRun(
  slot: number,
  profileId: string,
  {
    saves = runSaves,
    holds = slotHolds,
  }: { saves?: Pick<RunSaves, 'read' | 'remove'>; holds?: typeof slotHolds } = {},
): Promise<SavedRun> {
  // What the current checkpoint has been found to be, when its backup is to be looked at.
  let current: 'unusable' | 'newer' | undefined;
  for (const from of [undefined, 'backup'] as const) {
    const read = await saves.read(slot, from);
    if (read.status === 'none') break;
    if (read.status === 'failed') return { status: 'keep' };
    if (read.status === 'unreadable') {
      current ??= 'unusable';
      break;
    }
    // The store gives the backup at once for a current record that is no JSON.
    if (read.source === 'backup') current ??= 'unusable';
    const verdict = judge(read.checkpoint, profileId);
    if (verdict === 'continue') {
      const { checkpoint } = read.checkpoint as { checkpoint: Checkpoint };
      return { status: current === 'newer' ? 'older-backup' : 'continue', checkpoint };
    }
    if (current) break;
    if (verdict === 'foreign') {
      // A stale tab must not remove the save of the profile that has the slot now.
      if (!holds(slot, profileId)) return { status: 'keep' };
      saves.remove(slot);
      return { status: 'none' };
    }
    if (verdict === 'older') {
      const enemySources = savedEnemySources(read.checkpoint);
      return {
        status: 'outdated',
        localSources: hadLocalSources(read.checkpoint),
        ...(enemySources ? { enemySources } : {}),
      };
    }
    current = verdict === 'newer' ? 'newer' : 'unusable';
  }
  return { status: current ?? 'none' };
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
