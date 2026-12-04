/**
 * Whether the menu has a run to continue (plan, workstream C): the slot's run save, if it is this
 * profile's and can be restored. Nothing here throws.
 */
import type { Checkpoint } from '../simulation/checkpoint';
import { restoreCheckpoint } from '../simulation/checkpoint-restore';
import { runSaves, type RunSaves } from './run-saves';

export type SavedRun = { status: 'none' } | { status: 'continue'; checkpoint: Checkpoint };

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
 * The run to continue in the slot, for the profile. A save of another profile is removed, unless
 * `removeForeign` is off. An unreadable current checkpoint gives way to the backup. A save of
 * another save-format version is no run to continue and is left as it is.
 */
export async function findSavedRun(
  slot: number,
  profileId: string,
  {
    saves = runSaves,
    removeForeign = true,
  }: { saves?: Pick<RunSaves, 'read' | 'remove'>; removeForeign?: boolean } = {},
): Promise<SavedRun> {
  for (const from of [undefined, 'backup'] as const) {
    const read = await saves.read(slot, from);
    if (read.status !== 'ok') break;
    const verdict = judge(read.checkpoint, profileId);
    if (verdict === 'continue') {
      const { checkpoint } = read.checkpoint as { checkpoint: Checkpoint };
      return { status: 'continue', checkpoint };
    }
    if (verdict === 'foreign' && removeForeign) saves.remove(slot);
    // Only an unreadable current checkpoint has another one behind it.
    if (verdict !== 'unreadable' || read.source === 'backup') break;
  }
  return { status: 'none' };
}
