import { describe, expect, test } from 'bun:test';
import { findSavedRun, savesForNewRun, type SavedRun } from '../src/game/services/continue-run';
import { createRunSaves } from '../src/game/services/run-saves';
import type { RunRead, RunStore } from '../src/game/services/run-store';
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
    holds: () => true,
  };
}

/** The slot holds another profile now. */
const replaced = () => false;
const none = { status: 'none' } as const;
const keep = { status: 'keep' } as const;
const unusable = { status: 'unusable' } as const;
const reads = (status: 'none' | 'failed' | 'unreadable') => ({
  saves: { read: async (): Promise<RunRead> => ({ status }), remove() {} },
});

describe('findSavedRun', () => {
  test('gives the saved run of the profile', async () => {
    const mine = save();
    const found = slot(mine);
    expect(await findSavedRun(2, 'ann', found)).toEqual({
      status: 'continue',
      checkpoint: mine.checkpoint,
    });
    expect(found.removed).toEqual([]);
  });

  test('is free without a save, and tells a damaged one from a store that does not say', async () => {
    expect(await findSavedRun(1, 'ann', reads('none'))).toEqual(none);
    expect(await findSavedRun(1, 'ann', reads('failed'))).toEqual(keep);
    expect(await findSavedRun(1, 'ann', reads('unreadable'))).toEqual(unusable);
  });

  test('removes a save of another profile, and does not offer it', async () => {
    const found = slot(save('bob'), save('bob'));
    expect(await findSavedRun(3, 'ann', found)).toEqual(none);
    expect(found.removed).toEqual([3]);
  });

  test('leaves the save of the profile that has the slot now', async () => {
    const found = slot(save('bob'));
    expect(await findSavedRun(3, 'ann', { ...found, holds: replaced })).toEqual(keep);
    expect(found.removed).toEqual([]);
  });

  test('takes the backup when the current checkpoint cannot be read', async () => {
    const backup = save();
    const broken = [
      'junk',
      { profileId: 'ann' },
      { profileId: 'ann', checkpoint: { version: backup.checkpoint.version } },
    ];
    for (const current of broken) {
      const found = slot(current, backup);
      expect(await findSavedRun(1, 'ann', found)).toEqual({
        status: 'continue',
        checkpoint: backup.checkpoint,
      });
      expect(found.removed).toEqual([]);
    }
    expect(await findSavedRun(1, 'ann', slot('junk', 'junk'))).toEqual(unusable);
    expect(await findSavedRun(1, 'ann', slot('junk'))).toEqual(unusable);
  });

  /** A save as another version of the game would have written it. */
  const stale = () => {
    const other = save();
    other.checkpoint.version += 1;
    return other;
  };
  const outdated = { status: 'outdated' } as const;

  test('tells a save of another version from a damaged one, and leaves it', async () => {
    // The backup, though it matches, is not tried: the current checkpoint can be read.
    const found = slot(stale(), save());
    expect(await findSavedRun(1, 'ann', found)).toEqual(outdated);
    expect(found.removed).toEqual([]);
    expect(await findSavedRun(1, 'ann', slot(stale()))).toEqual(outdated);
  });

  test('says the same of a backup of another version behind a damaged checkpoint', async () => {
    const found = slot('junk', stale());
    expect(await findSavedRun(1, 'ann', found)).toEqual(outdated);
    expect(found.removed).toEqual([]);
  });
});

describe('savesForNewRun', () => {
  /** Run saves over a store that only records its calls. */
  function recording() {
    const calls: string[] = [];
    const store: RunStore = {
      async write(index) {
        calls.push(`write ${index}`);
        return true;
      },
      async read() {
        return { status: 'none' };
      },
      async remove(index) {
        calls.push(`remove ${index}`);
        return true;
      },
    };
    return { calls, saves: createRunSaves(store) };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const holds = () => true;

  for (const status of ['keep', 'unusable', 'outdated', 'none'] as const)
    for (const write of ['write', 'writeNow'] as const)
      test(`${write} of a run started on a "${status}" slot`, async () => {
        const { calls, saves } = recording();
        const answer = Promise.resolve<SavedRun>({ status });
        let told = 0;
        const run = savesForNewRun(1, 'ann', {
          replace: false,
          answer,
          saves,
          holds,
          onSkip: () => told++,
        })!;
        run[write](1, save());
        await settle();
        expect(calls).toEqual(status === 'none' ? ['write 1'] : []);
        // A run that does not save says so.
        expect(told).toBe(status === 'none' ? 0 : 1);
      });

  test('waits for a late answer before it writes', async () => {
    const { calls, saves } = recording();
    let resolve!: (found: SavedRun) => void;
    const answer = new Promise<SavedRun>((done) => (resolve = done));
    savesForNewRun(1, 'ann', { replace: false, answer, saves, holds })!.write(1, save());
    await settle();
    expect(calls).toEqual([]);
    resolve(none);
    await settle();
    expect(calls).toEqual(['write 1']);
  });

  test('after New game removes the old save first, then writes', async () => {
    const { calls, saves } = recording();
    const answer = Promise.resolve<SavedRun>(keep);
    savesForNewRun(2, 'ann', { replace: true, answer, saves, holds })!.write(2, save());
    await settle();
    expect(calls).toEqual(['remove 2', 'write 2']);
  });

  test('after New game in a stale tab removes and writes nothing', async () => {
    const { calls, saves } = recording();
    const answer = Promise.resolve<SavedRun>(none);
    let told = 0;
    const onSkip = () => told++;
    expect(
      savesForNewRun(2, 'ann', { replace: true, answer, saves, holds: replaced, onSkip }),
    ).toBeNull();
    await settle();
    expect(calls).toEqual([]);
    expect(told).toBe(1);
  });
});
