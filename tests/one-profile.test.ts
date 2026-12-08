import { expect, test } from 'bun:test';
import { defaultProfile, profileRecord } from '../src/game/core/profile-validation';
import type { Profile } from '../src/game/core/types';
import {
  endSession,
  loadSlot,
  migrateToOneProfile,
  readProfileTanks,
  slotExpectation,
  startOneProfile,
} from '../src/game/services/profile-slots';
import { STARTER } from './fixtures/starter-new-code';
import { normalizeDesign } from '../src/game/simulation/design-stats';

// One profile per browser (decision 170): the migration that keeps the active slot and deletes the
// others once, and the Play that follows it. These replace what the profile selector's tests
// covered of choosing a slot (see the plan's "Tests retired or rewritten"); what the services still
// do with slots (rename, copy, delete, export, import) is tested in `profile-slots.test.ts`.
const BASE = 'soaptank.profile.v1';
const SELECTED = `${BASE}.selected`;
const MARKER = `${BASE}.one`;
const key = (n: number) => (n === 1 ? BASE : `${BASE}.${n}`);
const drafts = (n: number) => `soaptank.editor-drafts.v1.${n}`;

interface Fake {
  items: Map<string, string>;
  failGetKeys?: Set<string>;
  failSetKeys?: Set<string>;
  failRemoveKeys?: Set<string>;
  failAll?: boolean;
  /** Runs before every read, so a test can let "another tab" act between two reads. */
  onGet?: (key: string) => void;
}
function withStorage(run: (storage: Fake) => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage: Fake = { items: new Map() };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (name: string) => {
        storage.onGet?.(name);
        if (storage.failAll || storage.failGetKeys?.has(name)) throw new Error('blocked');
        return storage.items.get(name) ?? null;
      },
      setItem: (name: string, value: string) => {
        if (storage.failAll || storage.failSetKeys?.has(name)) throw new Error('quota');
        storage.items.set(name, value);
      },
      removeItem: (name: string) => {
        if (storage.failAll || storage.failRemoveKeys?.has(name)) throw new Error('blocked');
        storage.items.delete(name);
      },
    },
  });
  const error = console.error;
  console.error = () => {};
  endSession();
  try {
    run(storage);
  } finally {
    console.error = error;
    endSession();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}

const tank = (id: string, name: string) =>
  normalizeDesign({ ...STARTER, id, name, author: 'Ann', avatar: false });
/** A stored profile with its own tanks, favorites, level and settings, so "intact" means something. */
function profile(id: string, name: string, over: Partial<Profile> = {}): Profile {
  return {
    ...defaultProfile(),
    id,
    name,
    tanks: [tank(`L${id}1`, `${name} one`), tank(`L${id}2`, `${name} two`)],
    favoriteTanks: [`L${id}1`],
    highestLevel: 3,
    lastPlayed: 1_700_000_000_000,
    ...over,
  };
}
function put(storage: Fake, slot: number, p: Profile) {
  storage.items.set(key(slot), JSON.stringify(profileRecord(p)));
}
/** What is stored, as a plain object, to compare before and after. */
const snapshot = (storage: Fake) => Object.fromEntries([...storage.items].sort());
const stored = (storage: Fake, slot: number) => storage.items.get(key(slot));
const slotsHeld = (storage: Fake) => [1, 2, 3, 4, 5, 6].filter((n) => storage.items.has(key(n)));

test('the selected profile stays exactly as it was and the others are deleted, once', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(
      storage,
      2,
      profile('b', 'Bea', { settings: { ...defaultProfile().settings, drawSize: 3 } }),
    );
    put(storage, 3, profile('c', 'Cy'));
    storage.items.set(SELECTED, '2');
    const kept = stored(storage, 2);
    const result = migrateToOneProfile();
    expect(result).toEqual({ state: 'done', kept: 2, removed: [1, 3] });
    expect(slotsHeld(storage)).toEqual([2]);
    // Byte for byte: nothing was written to the profile that stays, not even a stamp.
    expect(stored(storage, 2)).toBe(kept!);
    expect(storage.items.get(SELECTED)).toBe('2');
    expect(storage.items.get(MARKER)).toBe('1');
    // It still loads, with everything it had.
    const loaded = loadSlot(2, slotExpectation(2)!);
    expect(loaded?.profile.name).toBe('Bea');
    expect(loaded?.profile.tanks.map((t) => t.name)).toEqual(['Bea one', 'Bea two']);
    expect(loaded?.profile.favoriteTanks).toEqual(['Lb1']);
    expect(loaded?.profile.highestLevel).toBe(3);
    expect(loaded?.profile.settings.drawSize).toBe(3);
  });
});

test('a removed profile takes its editor drafts with it; the one that stays keeps its drafts', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    storage.items.set(SELECTED, '1');
    storage.items.set(drafts(1), 'kept drafts');
    storage.items.set(drafts(2), 'gone drafts');
    expect(migrateToOneProfile()).toEqual({ state: 'done', kept: 1, removed: [2] });
    expect(storage.items.get(drafts(1))).toBe('kept drafts');
    expect(storage.items.has(drafts(2))).toBe(false);
  });
});

test('it runs once: with the marker set it does nothing, even if more slots hold profiles', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    storage.items.set(SELECTED, '1');
    expect(migrateToOneProfile()).toEqual({ state: 'done', kept: 1, removed: [] });
    // An older tab of the game writes another profile later: it is not the migration's any more.
    put(storage, 4, profile('d', 'Dee'));
    const before = snapshot(storage);
    expect(migrateToOneProfile()).toEqual({ state: 'already' });
    expect(snapshot(storage)).toEqual(before);
  });
});

test('one profile, or none, has nothing to delete and is marked done', () => {
  withStorage((storage) => {
    expect(migrateToOneProfile()).toEqual({ state: 'done', kept: null, removed: [] });
    expect(storage.items.get(MARKER)).toBe('1');
  });
  withStorage((storage) => {
    // The only profile is in slot 4 and the selection names an empty slot: still nothing to delete.
    put(storage, 4, profile('d', 'Dee'));
    storage.items.set(SELECTED, '2');
    const kept = stored(storage, 4);
    expect(migrateToOneProfile()).toEqual({ state: 'done', kept: 4, removed: [] });
    expect(stored(storage, 4)).toBe(kept!);
    expect(storage.items.get(SELECTED)).toBe('2');
  });
});

// Anything about the stored data that is not as expected: nothing is deleted, nothing is written,
// the active profile is not touched, no marker is set (it looks again next time).
const UNEXPECTED: [string, (storage: Fake) => void][] = [
  [
    'a slot that holds something that cannot be loaded',
    (storage) => storage.items.set(key(3), '{not json'),
  ],
  [
    'a slot written by a newer game',
    (storage) => storage.items.set(key(3), JSON.stringify({ ...profile('c', 'Cy'), version: 999 })),
  ],
  [
    'a slot the browser will not read',
    (storage) => {
      put(storage, 3, profile('c', 'Cy'));
      storage.failGetKeys = new Set([key(3)]);
    },
  ],
  ['no selection while several profiles load', (storage) => storage.items.delete(SELECTED)],
  ['a selection that names an empty slot', (storage) => storage.items.set(SELECTED, '5')],
  ['a selection that is not a slot number', (storage) => storage.items.set(SELECTED, 'two')],
  ['a selection written as 02', (storage) => storage.items.set(SELECTED, '02')],
  ['a selection written as 2.0', (storage) => storage.items.set(SELECTED, '2.0')],
  ['a selection outside the slots', (storage) => storage.items.set(SELECTED, '7')],
  ['an empty selection', (storage) => storage.items.set(SELECTED, '')],
];
for (const [what, arrange] of UNEXPECTED) {
  test(`unexpected data (${what}): nothing is deleted or written and the active profile is untouched`, () => {
    withStorage((storage) => {
      put(storage, 1, profile('a', 'Ann'));
      put(storage, 2, profile('b', 'Bea'));
      storage.items.set(SELECTED, '2');
      storage.items.set(drafts(1), 'drafts one');
      arrange(storage);
      const before = snapshot(storage);
      const result = migrateToOneProfile();
      expect(result.state).toBe('skipped');
      expect(snapshot(storage)).toEqual(before);
      expect(storage.items.has(MARKER)).toBe(false);
    });
  });
}

test('storage that cannot be read at all deletes nothing and sets nothing', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    storage.items.set(SELECTED, '1');
    const before = snapshot(storage);
    storage.failAll = true;
    expect(migrateToOneProfile().state).toBe('skipped');
    storage.failAll = false;
    expect(snapshot(storage)).toEqual(before);
  });
});

test('a profile that changes between the first look and its removal is left, and nothing is deleted', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    put(storage, 3, profile('c', 'Cy'));
    storage.items.set(SELECTED, '1');
    // Another tab replaces slot 3 after the first look at it.
    let reads = 0;
    storage.onGet = (name) => {
      if (name === key(3) && ++reads === 2) put(storage, 3, profile('z', 'Zed'));
    };
    const result = migrateToOneProfile();
    expect(result.state).toBe('skipped');
    storage.onGet = undefined;
    // Every slot is looked at again before the first removal, so nothing at all was deleted: slot 2
    // is still there, slot 3 holds the new profile, slot 1 is intact, and no marker is set, so the
    // next run starts again from what is there then.
    expect(slotsHeld(storage)).toEqual([1, 2, 3]);
    expect(stored(storage, 3)).toContain('Zed');
    expect(stored(storage, 2)).toContain('Bea');
    expect(stored(storage, 1)).toContain('Ann');
    expect(storage.items.has(MARKER)).toBe(false);
  });
});

test('a profile that changes in the moment between the last check and its removal stops it part way', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    put(storage, 3, profile('c', 'Cy'));
    storage.items.set(SELECTED, '1');
    const kept = stored(storage, 1);
    // The third look at slot 3 (the first was the read of every slot, the second the check before
    // the first removal) finds another profile there: slot 2 is gone already, slot 3 is left.
    let reads = 0;
    storage.onGet = (name) => {
      if (name === key(3) && ++reads === 3) put(storage, 3, profile('z', 'Zed'));
    };
    const result = migrateToOneProfile();
    storage.onGet = undefined;
    expect(result).toEqual({ state: 'failed', removed: [2] });
    expect(stored(storage, 3)).toContain('Zed');
    expect(stored(storage, 1)).toBe(kept!);
    expect(storage.items.has(MARKER)).toBe(false);
  });
});

test('the profile that stays changing between the first look and a removal stops the migration', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    storage.items.set(SELECTED, '1');
    let reads = 0;
    storage.onGet = (name) => {
      // The second look at slot 1 (just before the removal of slot 2) finds another profile.
      if (name === key(1) && ++reads === 2) put(storage, 1, profile('y', 'Yan'));
    };
    const result = migrateToOneProfile();
    storage.onGet = undefined;
    expect(result.state).toBe('skipped');
    expect(stored(storage, 2)).toContain('Bea');
    expect(storage.items.has(MARKER)).toBe(false);
  });
});

test('a removal the browser refuses stops it, never touches the active profile, and finishes next time', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    put(storage, 3, profile('c', 'Cy'));
    storage.items.set(SELECTED, '1');
    const kept = stored(storage, 1);
    storage.failRemoveKeys = new Set([key(3)]);
    const result = migrateToOneProfile();
    expect(result).toEqual({ state: 'failed', removed: [2] });
    expect(stored(storage, 1)).toBe(kept!);
    expect(storage.items.has(key(3))).toBe(true);
    expect(storage.items.has(MARKER)).toBe(false);
    // The cause goes away: the next run removes what is left.
    storage.failRemoveKeys = undefined;
    expect(migrateToOneProfile()).toEqual({ state: 'done', kept: 1, removed: [3] });
    expect(slotsHeld(storage)).toEqual([1]);
    expect(stored(storage, 1)).toBe(kept!);
  });
});

test('Play starts the selected profile after the migration, stamping only that one', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    storage.items.set(SELECTED, '2');
    const started = startOneProfile(1_800_000_000_000);
    expect(started).toEqual({
      ok: true,
      choice: { slot: 2, saved: true, expect: { state: 'ok', id: 'b' } },
    });
    expect(slotsHeld(storage)).toEqual([2]);
    const after = JSON.parse(stored(storage, 2)!);
    expect(after.lastPlayed).toBe(1_800_000_000_000);
    expect(after.name).toBe('Bea');
    expect(after.favoriteTanks).toEqual(['Lb1']);
    expect(after.highestLevel).toBe(3);
  });
});

test('Play on a fresh browser makes the one profile in the first slot', () => {
  withStorage((storage) => {
    const started = startOneProfile(1_800_000_000_000);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.choice.slot).toBe(1);
    expect(started.choice.saved).toBe(true);
    expect(slotsHeld(storage)).toEqual([1]);
    expect(storage.items.get(SELECTED)).toBe('1');
    expect(JSON.parse(stored(storage, 1)!).name).toBe('Player');
  });
});

test('with unexpected data Play starts the profile the game would have played and writes nothing', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    storage.items.set(key(3), '{not json');
    storage.items.set(SELECTED, '2');
    const before = snapshot(storage);
    const started = startOneProfile(1_800_000_000_000);
    expect(started).toEqual({
      ok: true,
      choice: { slot: 2, saved: true, expect: { state: 'ok', id: 'b' } },
    });
    // Not a stamp, not the selection, no marker: the data is as it was.
    expect(snapshot(storage)).toEqual(before);
  });
});

test('a profile that cannot be loaded is never replaced by a new one, which a later fix could then delete it for', () => {
  withStorage((storage) => {
    // Slot 1 was played last and now cannot be loaded (a newer game wrote it); the others are empty.
    storage.items.set(
      key(1),
      JSON.stringify({ ...profileRecord(profile('a', 'Ann')), version: 999 }),
    );
    storage.items.set(SELECTED, '1');
    const before = snapshot(storage);
    expect(startOneProfile(1_800_000_000_000)).toEqual({
      ok: true,
      choice: { slot: null, saved: false, expect: null },
    });
    // No profile was made in slot 2, the selection stays on the broken one, no marker.
    expect(snapshot(storage)).toEqual(before);
    // The game is fixed: the profile loads again and it is the one the game plays, as it was.
    storage.items.set(key(1), JSON.stringify(profileRecord(profile('a', 'Ann'))));
    const started = startOneProfile(1_800_000_001_000);
    expect(started.ok && started.choice.slot).toBe(1);
    expect(slotsHeld(storage)).toEqual([1]);
    expect(JSON.parse(stored(storage, 1)!).name).toBe('Ann');
  });
});

test('with a broken profile and a healthy one, Play plays the healthy one and leaves the selection alone', () => {
  withStorage((storage) => {
    storage.items.set(key(1), '{not json');
    put(storage, 2, profile('b', 'Bea'));
    storage.items.set(SELECTED, '1');
    const before = snapshot(storage);
    expect(startOneProfile(1_800_000_000_000)).toEqual({
      ok: true,
      choice: { slot: 2, saved: true, expect: { state: 'ok', id: 'b' } },
    });
    expect(snapshot(storage)).toEqual(before);
  });
});

test('with several profiles and no clear selection nothing is deleted, however often Play is pressed', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    const before = snapshot(storage);
    for (let press = 0; press < 3; press++) {
      expect(startOneProfile(1_800_000_000_000)).toEqual({
        ok: true,
        choice: { slot: 1, saved: true, expect: { state: 'ok', id: 'a' } },
      });
      // The selection is not written, so the next press is as unclear as this one.
      expect(snapshot(storage)).toEqual(before);
    }
  });
});

test('Play with no slot that can be used plays in memory and never saves', () => {
  withStorage((storage) => {
    storage.failAll = true;
    expect(startOneProfile()).toEqual({
      ok: true,
      choice: { slot: null, saved: false, expect: null },
    });
  });
  withStorage((storage) => {
    for (const n of [1, 2, 3, 4, 5, 6]) storage.items.set(key(n), '{not json');
    const before = snapshot(storage);
    expect(startOneProfile()).toEqual({
      ok: true,
      choice: { slot: null, saved: false, expect: null },
    });
    expect(snapshot(storage)).toEqual(before);
  });
});

test('Play starts even when the browser will not write the stamp, and says it was not saved', () => {
  withStorage((storage) => {
    put(storage, 1, profile('a', 'Ann'));
    storage.items.set(SELECTED, '1');
    // The migration's marker may be written, the profile's own key may not.
    storage.failSetKeys = new Set([key(1)]);
    const started = startOneProfile();
    expect(started).toEqual({
      ok: true,
      choice: { slot: 1, saved: false, expect: { state: 'ok', id: 'a' } },
    });
  });
});

test('the import offer reads the tanks of the one profile, not of every slot', () => {
  withStorage((storage) => {
    expect(readProfileTanks()).toEqual([]);
    put(storage, 1, profile('a', 'Ann'));
    put(storage, 2, profile('b', 'Bea'));
    storage.items.set(SELECTED, '2');
    const found = readProfileTanks();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ slot: 2, name: 'Bea', profileId: 'b' });
    expect(found[0].tanks.map((t) => t.name)).toEqual(['Bea one', 'Bea two']);
    // A selection that no longer loads: the profile the game would play instead.
    storage.items.set(SELECTED, '5');
    expect(readProfileTanks()[0]).toMatchObject({ slot: 1, name: 'Ann' });
  });
});
