import { describe, expect, test } from 'bun:test';
import { findSavedRun } from '../src/game/services/continue-run';
import type { RunRead } from '../src/game/services/run-store';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { World } from '../src/game/simulation/world';

function save(profileId = 'ann') {
  const result = captureCheckpoint(new World([], [], 7));
  if (!result.safe) throw new Error(result.reason);
  return { profileId, checkpoint: result.checkpoint };
}

/** A slot holding these records; `undefined` is no record, as the run store reads it. */
function slot(current?: unknown, backup?: unknown) {
  const removed: number[] = [];
  return {
    removed,
    saves: {
      async read(_: number, from?: 'backup'): Promise<RunRead> {
        if (from !== 'backup' && current !== undefined)
          return { status: 'ok', checkpoint: current, source: 'current' };
        return backup === undefined
          ? { status: 'none' }
          : { status: 'ok', checkpoint: backup, source: 'backup' };
      },
      remove(index: number) {
        removed.push(index);
      },
    },
  };
}

const none = { status: 'none' } as const;

describe('findSavedRun', () => {
  test('gives the saved run of the profile', async () => {
    const mine = save();
    const { saves, removed } = slot(mine);
    expect(await findSavedRun(2, 'ann', { saves })).toEqual({
      status: 'continue',
      checkpoint: mine.checkpoint,
    });
    expect(removed).toEqual([]);
  });

  test('has no run without a save, or when the storage cannot be read', async () => {
    expect(await findSavedRun(1, 'ann', slot())).toEqual(none);
    const saves = { read: async (): Promise<RunRead> => ({ status: 'failed' }), remove() {} };
    expect(await findSavedRun(1, 'ann', { saves })).toEqual(none);
  });

  test('removes a save of another profile, and does not offer it', async () => {
    const { saves, removed } = slot(save('bob'), save('bob'));
    expect(await findSavedRun(3, 'ann', { saves })).toEqual(none);
    expect(removed).toEqual([3]);
  });

  test('keeps the save of another profile when it may not remove', async () => {
    const { saves, removed } = slot(save('bob'));
    expect(await findSavedRun(3, 'ann', { saves, removeForeign: false })).toEqual(none);
    expect(removed).toEqual([]);
  });

  test('takes the backup when the current checkpoint cannot be read', async () => {
    const backup = save();
    const broken = [
      'junk',
      { profileId: 'ann' },
      { profileId: 'ann', checkpoint: { version: backup.checkpoint.version } },
    ];
    for (const current of broken) {
      const { saves, removed } = slot(current, backup);
      expect(await findSavedRun(1, 'ann', { saves })).toEqual({
        status: 'continue',
        checkpoint: backup.checkpoint,
      });
      expect(removed).toEqual([]);
    }
    expect(await findSavedRun(1, 'ann', slot('junk', 'junk'))).toEqual(none);
  });

  test('offers nothing for another save-format version, and leaves it', async () => {
    const other = save();
    other.checkpoint.version += 1;
    const { saves, removed } = slot(other, save());
    expect(await findSavedRun(1, 'ann', { saves })).toEqual(none);
    expect(removed).toEqual([]);
  });
});
