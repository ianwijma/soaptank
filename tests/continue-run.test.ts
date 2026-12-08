import { describe, expect, test } from 'bun:test';
import { ENEMIES } from '../src/game/data/catalog';
import { findSavedRun, savesForNewRun, type SavedRun } from '../src/game/services/continue-run';
import { createRunSaves } from '../src/game/services/run-saves';
import type { RunRead, RunStore } from '../src/game/services/run-store';
import { CHECKPOINT_VERSION, captureCheckpoint } from '../src/game/simulation/checkpoint';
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

  /** A save as a game with this save-format version would have written it. */
  const versioned = (version: number) => {
    const other = save();
    other.checkpoint.version = version;
    return other;
  };
  const older = () => versioned(CHECKPOINT_VERSION - 1);
  const newer = () => versioned(CHECKPOINT_VERSION + 1);
  const outdated = { status: 'outdated', localSources: false } as const;

  test('tells a save of an older version from a damaged one, and leaves it', async () => {
    // The backup, though it matches, is not tried: the current checkpoint can be read.
    const found = slot(older(), save());
    expect(await findSavedRun(1, 'ann', found)).toEqual(outdated);
    expect(found.removed).toEqual([]);
    expect(await findSavedRun(1, 'ann', slot(older()))).toEqual(outdated);
  });

  test('says whether a save of an older version had the player’s enemy tanks', async () => {
    const mine = older();
    mine.checkpoint.enemySources.localTanks = [ENEMIES[0]];
    expect(await findSavedRun(1, 'ann', slot(mine))).toEqual({ ...outdated, localSources: true });
    // A save that does not say so in the way known today counts as without them.
    const odd = { profileId: 'ann', checkpoint: { version: CHECKPOINT_VERSION - 1 } };
    expect(await findSavedRun(1, 'ann', slot(odd))).toEqual(outdated);
  });

  // Decision 176 changed what a save that had the subscribed tanks on restarts with: the weekly pack
  // too, so the restarted run fights the same tanks. Every other source is kept as it was.
  test('gives every enemy source an old save had chosen, the subscribed one too (decision 161), with the weekly pack carried over (decision 176)', async () => {
    const chosen = older();
    chosen.checkpoint.enemySources.mix = 'community';
    chosen.checkpoint.enemySources.sources = ['library', 'subscribed'];
    expect(await findSavedRun(1, 'ann', slot(chosen))).toEqual({
      ...outdated,
      enemySources: { mix: 'community', sources: ['library', 'subscribed', 'weekly-pack'] },
    });
    // Only the subscribed source: no local tanks, the sources are still there.
    const followed = older();
    followed.checkpoint.enemySources.mix = 'mixed';
    followed.checkpoint.enemySources.sources = ['subscribed'];
    expect(await findSavedRun(1, 'ann', slot(followed))).toEqual({
      ...outdated,
      enemySources: { mix: 'mixed', sources: ['subscribed', 'weekly-pack'] },
    });
  });

  test('a save without the subscribed tanks, or with the weekly pack already, restarts as it was (decision 176)', async () => {
    for (const sources of [
      ['library'],
      ['weekly-pack'],
      ['subscribed', 'weekly-pack'],
      ['pack:1'],
    ]) {
      const stored = older();
      stored.checkpoint.enemySources.mix = 'mixed';
      stored.checkpoint.enemySources.sources = sources;
      expect(await findSavedRun(1, 'ann', slot(stored))).toEqual({
        ...outdated,
        enemySources: { mix: 'mixed', sources },
      });
    }
  });

  test('a save that names no source, or a damaged list, gives none', async () => {
    const none = older();
    delete (none.checkpoint.enemySources as { sources?: unknown }).sources;
    expect(await findSavedRun(1, 'ann', slot(none))).toEqual(outdated);
    const odd = older();
    (odd.checkpoint.enemySources as { sources: unknown }).sources = 'subscribed';
    expect(await findSavedRun(1, 'ann', slot(odd))).toEqual(outdated);
    const noMix = older();
    noMix.checkpoint.enemySources.sources = ['subscribed'];
    (noMix.checkpoint.enemySources as { mix: unknown }).mix = 'everything';
    expect(await findSavedRun(1, 'ann', slot(noMix))).toEqual(outdated);
    const junk = older();
    (junk.checkpoint.enemySources as { sources: unknown }).sources = [7, ''];
    expect(await findSavedRun(1, 'ann', slot(junk))).toEqual(outdated);
  });

  test('keeps a damaged save damaged, whatever its backup of another version is', async () => {
    for (const current of ['junk', { profileId: 'ann' }, versioned(-1), versioned(1.5)])
      for (const backup of [older(), newer(), save('bob')]) {
        const found = slot(current, backup);
        expect(await findSavedRun(1, 'ann', found)).toEqual(unusable);
        expect(found.removed).toEqual([]);
      }
    // What the store answers for a current record that is no JSON.
    expect(await findSavedRun(1, 'ann', slot(undefined, older()))).toEqual(unusable);
  });

  test('reports a save of a newer version, and plays only a backup it can read', async () => {
    const backup = save();
    const readable = slot(newer(), backup);
    expect(await findSavedRun(1, 'ann', readable)).toEqual({
      status: 'older-backup',
      checkpoint: backup.checkpoint,
    });
    for (const behind of [undefined, 'junk', older(), newer(), save('bob')]) {
      const found = slot(newer(), behind);
      expect(await findSavedRun(1, 'ann', found)).toEqual({ status: 'newer' });
      expect(found.removed).toEqual([]);
    }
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

  for (const status of ['keep', 'unusable', 'newer', 'none'] as const)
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
