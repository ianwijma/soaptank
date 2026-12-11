import { expect, test } from 'bun:test';
import { profileFromFile, profileToFile } from '../src/game/core/profile-file';
import { defaultProfile } from '../src/game/core/profile-validation';
import type { Profile } from '../src/game/core/types';
import { STARTER } from './fixtures/starter-new-code';
import { normalizeDesign } from '../src/game/simulation/design-stats';
import {
  SLOT_COUNT,
  deleteSlot as deleteExpecting,
  duplicateSlot as duplicateExpecting,
  endSession,
  exportSlot as exportExpecting,
  getLastUsedSlot,
  getSelectedSlot,
  getSessionId,
  importIntoSlot,
  listSlots,
  loadInMemoryProfile,
  loadSelectedProfile,
  loadSlot as loadExpecting,
  playSlot as playExpecting,
  profileFileName,
  readSlotTanks,
  readSlots,
  renameSlot as renameExpecting,
  saveSelectedProfile as saveBound,
  saveSlot,
  selectSlot,
  slotExpectation,
  type Chain,
  type SlotExpectation,
} from '../src/game/services/profile-slots';
import { PROFILE_FILE_MAX_CHARS } from '../src/game/core/profile-file';
import {
  loadProfile,
  loadProfileOfSlot as loadOfSlotExpecting,
  saveProfile as saveBoundProfile,
} from '../src/game/services/profile';

// Most tests act on what the slot holds right now. These wrappers name exactly that; the tests of
// the "expected record" rule (the end of this file) pass their own expectation to the real functions.
const nowOf = (n: number, chain?: Chain): SlotExpectation =>
  slotExpectation(n, chain) ?? { state: 'empty' };
const renameSlot = (n: number, name: string, chain?: Chain) =>
  renameExpecting(n, name, nowOf(n, chain), chain);
const duplicateSlot = (n: number, chain?: Chain) => duplicateExpecting(n, nowOf(n, chain), chain);
const exportSlot = (n: number, chain?: Chain) => exportExpecting(n, nowOf(n, chain), chain);
const loadSlot = (n: number, chain?: Chain) => loadExpecting(n, nowOf(n, chain), chain);
const playSlot = (n: number, now?: number, chain?: Chain) =>
  playExpecting(n, nowOf(n, chain), now, chain);
const loadProfileOfSlot = (n: number | null) =>
  loadOfSlotExpecting(n, n === null ? null : nowOf(n));

// Slot 1 is stored under the original key; slots 2 to 6 append their number.
const SLOT_1_KEY = 'soaptank.profile.v1';
const SELECTED = `${SLOT_1_KEY}.selected`;
const slot = (n: number) => (n === 1 ? SLOT_1_KEY : `${SLOT_1_KEY}.${n}`);
interface Fake {
  items: Map<string, string>;
  failGet?: boolean;
  failSet?: boolean;
  failRemove?: boolean;
  /** Only these keys fail (a read that throws, a write or a removal that throws). */
  failGetKeys?: Set<string>;
  failSetKeys?: Set<string>;
  failRemoveKeys?: Set<string>;
  /** Runs before every read, so a test can let "another tab" act between two reads. */
  onGet?: (key: string) => void;
}
function withStorage(run: (storage: Fake) => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage: Fake = { items: new Map() };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => {
        storage.onGet?.(key);
        if (storage.failGet || storage.failGetKeys?.has(key)) throw new Error('blocked');
        return storage.items.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (storage.failSet || storage.failSetKeys?.has(key)) throw new Error('quota');
        storage.items.set(key, value);
      },
      removeItem: (key: string) => {
        if (storage.failRemove || storage.failRemoveKeys?.has(key)) throw new Error('blocked');
        storage.items.delete(key);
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
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}
// What the game stores: a design always carries the numbers calculated from its parts.
const enemy = normalizeDesign({
  ...STARTER,
  id: 'L10000001',
  name: 'Saved enemy',
  avatar: false,
});
function profile(over: Partial<Profile> = {}): Profile {
  return { ...defaultProfile(), ...over };
}
// The older tests below hold a profile made by `profile()` (no id) and mean "the game's profile":
// these stand-ins give it the id of the bound game, as the game's own copy has. What a profile of
// ANOTHER id does is tested with `saveBound` itself, in the tests at the end of this file.
const asMine = (p: Profile): Profile => ({ ...p, id: p.id || (getSessionId() ?? '') });
const saveSelectedProfile = (p: Profile) => saveBound(asMine(p));
const saveProfile = (p: Profile) => saveBoundProfile(asMine(p));
// Deleting what the slot holds right now (an expectation made from the slot itself); false when
// there is no such expectation (an unreadable or unknown slot) or the delete failed.
const deleteSlot = (slotNumber: number) => {
  const expected = slotExpectation(slotNumber);
  return expected === null
    ? deleteExpecting(slotNumber, { state: 'empty' }).ok
    : deleteExpecting(slotNumber, expected).ok;
};
/** A loaded profile carries an id the service assigned: any string. */
const withId = (p: Profile) => ({ ...p, id: expect.any(String) });
const idOf = (storage: { items: Map<string, string> }, key: string): string =>
  JSON.parse(storage.items.get(key)!).id;
const v1 = (over: Record<string, unknown> = {}) => {
  const { name: _n, lastPlayed: _l, ...rest } = profile({ progression: [STARTER] });
  return JSON.stringify({ ...rest, version: 1, ...over });
};
const BROKEN = ['{not json', JSON.stringify({ ...profile(), version: 13 })];
const states = () => listSlots().map((s) => s.state);

test('an empty store lists six empty slots and reads nothing as selected', () => {
  withStorage((storage) => {
    expect(SLOT_COUNT).toBe(6);
    expect(listSlots()).toEqual(
      Array.from({ length: 6 }, (_, i) => ({ slot: i + 1, state: 'empty' })),
    );
    expect(getSelectedSlot()).toBeNull();
    expect(storage.items.size).toBe(0);
  });
});

test('an existing profile under the original key is slot 1 and upgrades on load, nothing moves', () => {
  withStorage((storage) => {
    const raw = v1();
    storage.items.set(SLOT_1_KEY, raw);
    const loaded = loadSelectedProfile();
    expect(loaded.slot).toBe(1);
    expect(loaded.profile).toEqual(
      withId({ ...profile({ progression: [STARTER] }), name: 'Player' }),
    );
    expect(listSlots()[0]).toMatchObject({ slot: 1, state: 'ok' });
    // Reading copied, moved and wrote nothing; the first save writes version 12 to the same key.
    expect([...storage.items.keys()]).toEqual([SLOT_1_KEY]);
    expect(storage.items.get(SLOT_1_KEY)).toBe(raw);
    expect(saveSelectedProfile(loaded.profile)).toBe(true);
    expect([...storage.items.keys()]).toEqual([SLOT_1_KEY]);
    expect(JSON.parse(storage.items.get(SLOT_1_KEY)!).version).toBe(12);
  });
});

test('deleting slot 1 leaves nothing behind that could come back', () => {
  withStorage((storage) => {
    storage.items.set(SLOT_1_KEY, v1());
    expect(deleteSlot(1)).toBe(true);
    expect(storage.items.size).toBe(0);
    expect(listSlots()[0]).toEqual({ slot: 1, state: 'empty' });
    expect(loadSelectedProfile()).toEqual({ profile: withId(defaultProfile()), slot: 1 });
    expect(storage.items.size).toBe(0);
  });
});

test('each slot is empty, ok with a summary, or broken with its reason', () => {
  withStorage((storage) => {
    storage.items.set(
      slot(1),
      JSON.stringify(
        profile({
          name: 'Ada',
          lastPlayed: 99,
          progression: [STARTER, STARTER, STARTER],
          tanks: [STARTER, enemy],
        }),
      ),
    );
    storage.items.set(slot(2), '{not json');
    storage.items.set(slot(3), JSON.stringify({ ...profile(), version: 13 }));
    storage.items.set(slot(4), JSON.stringify({ ...profile(), version: 'x' }));
    expect(listSlots()).toEqual([
      // STARTER is a built-in tank, so only the saved enemy is the player's own.
      {
        slot: 1,
        state: 'ok',
        summary: { name: 'Ada', lastPlayed: 99, highestLevel: 2, savedTanks: 1 },
      },
      { slot: 2, state: 'broken', reason: 'unreadable' },
      { slot: 3, state: 'broken', reason: 'newer' },
      { slot: 4, state: 'broken', reason: 'unreadable' },
      { slot: 5, state: 'empty' },
      { slot: 6, state: 'empty' },
    ]);
  });
});

test('an upgrade step that throws marks the slot failed, and a fix makes it load again', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), v1());
    const failing = {
      steps: [
        () => {
          throw new Error('boom');
        },
      ],
      current: 2,
    };
    expect(listSlots(failing)[0]).toEqual({ slot: 1, state: 'broken', reason: 'failed' });
    expect(listSlots()[0]).toMatchObject({ state: 'ok' });
    expect(storage.items.get(slot(1))).toBe(v1());
  });
});

test('highest level is the history length minus 1, never below 0', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile()));
    storage.items.set(slot(2), JSON.stringify(profile({ progression: [STARTER] })));
    storage.items.set(slot(3), JSON.stringify(profile({ progression: Array(7).fill(STARTER) })));
    const levels = listSlots().map((s) => (s.state === 'ok' ? s.summary.highestLevel : null));
    expect(levels.slice(0, 3)).toEqual([0, 0, 6]);
  });
});

test('a broken slot is never changed by list, select-other, save-other, load or rename-other', () => {
  for (const raw of BROKEN)
    withStorage((storage) => {
      storage.items.set(slot(1), raw);
      storage.items.set(slot(2), JSON.stringify(profile({ name: 'Two' })));
      listSlots();
      expect(selectSlot(2).ok).toBe(true);
      expect(saveSlot(2, profile({ name: 'Two', achievements: ['x'] }))).toBe(true);
      expect(loadProfile().name).toBe('Two');
      expect(saveProfile(profile({ name: 'Two', achievements: ['y'] }))).toBe(true);
      expect(renameSlot(2, 'Deux').ok).toBe(true);
      expect(duplicateSlot(2)).toEqual({ ok: true, slot: 3 });
      expect(deleteSlot(3)).toBe(true);
      expect(storage.items.get(slot(1))).toBe(raw);
    });
});

test('selecting, saving into, renaming, copying or exporting a broken slot is refused', () => {
  for (const raw of BROKEN)
    withStorage((storage) => {
      storage.items.set(slot(1), raw);
      expect(selectSlot(1).ok).toBe(false);
      expect(saveSlot(1, profile())).toBe(false);
      expect(renameSlot(1, 'New').ok).toBe(false);
      expect(duplicateSlot(1).ok).toBe(false);
      expect(importIntoSlot(1, profileToFile(profile())).ok).toBe(false);
      expect(getSelectedSlot()).toBeNull();
      expect(storage.items.get(slot(1))).toBe(raw);
      expect(storage.items.has(SELECTED)).toBe(false);
    });
});

test('only an explicit delete clears a broken slot, then a file can go into it', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), BROKEN[1]);
    expect(deleteSlot(1)).toBe(true);
    expect(states()[0]).toBe('empty');
    expect(importIntoSlot(1, profileToFile(profile({ name: 'Back' }))).ok).toBe(true);
    expect(listSlots()[0]).toMatchObject({ state: 'ok', summary: { name: 'Back' } });
  });
});

test('selecting an empty slot makes a default profile there and stamps the time', () => {
  withStorage((storage) => {
    expect(selectSlot(3, 1234)).toEqual({ ok: true });
    expect(getSelectedSlot()).toBe(3);
    expect(loadSelectedProfile().slot).toBe(3);
    expect(storage.items.get(SELECTED)).toBe('3');
    expect(JSON.parse(storage.items.get(slot(3))!)).toMatchObject({
      version: 12,
      name: 'Player',
      lastPlayed: 1234,
    });
    expect(loadProfile().lastPlayed).toBe(1234);
  });
});

test('selecting an ok slot stamps the time and keeps the rest; bad numbers are refused', () => {
  withStorage((storage) => {
    storage.items.set(slot(2), JSON.stringify(profile({ name: 'Two', achievements: ['m'] })));
    expect(selectSlot(2, 55).ok).toBe(true);
    expect(loadProfile()).toEqual(
      withId(profile({ name: 'Two', achievements: ['m'], lastPlayed: 55 })),
    );
    for (const n of [0, 7, 1.5, NaN]) expect(selectSlot(n).ok).toBe(false);
    expect(getSelectedSlot()).toBe(2);
  });
});

test('the last-used slot is still reported when that profile no longer loads', () => {
  withStorage((storage) => {
    expect(getLastUsedSlot()).toBeNull();
    expect(selectSlot(2).ok).toBe(true);
    expect(getLastUsedSlot()).toBe(2);
    storage.items.set(slot(2), JSON.stringify({ ...profile(), version: 999 }));
    expect(getSelectedSlot()).toBeNull();
    expect(getLastUsedSlot()).toBe(2);
    expect(deleteSlot(2)).toBe(true);
    expect(getLastUsedSlot()).toBeNull();
  });
});

test('load and save use the selected slot', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'One' })));
    storage.items.set(slot(4), JSON.stringify(profile({ name: 'Four' })));
    selectSlot(4);
    expect(loadProfile().name).toBe('Four');
    expect(saveProfile(profile({ name: 'Four', achievements: ['z'] }))).toBe(true);
    expect(JSON.parse(storage.items.get(slot(4))!).achievements).toEqual(['z']);
    expect(JSON.parse(storage.items.get(slot(1))!).name).toBe('One');
  });
});

test('with nothing selected, load takes the first ok slot, else slot 1, never a broken one', () => {
  withStorage((storage) => {
    expect(loadProfile()).toEqual(withId(defaultProfile()));
    expect(saveProfile(profile({ achievements: ['a'] }))).toBe(true);
    expect(JSON.parse(storage.items.get(slot(1))!).achievements).toEqual(['a']);
    storage.items.clear();
    storage.items.set(slot(1), BROKEN[0]);
    storage.items.set(slot(3), JSON.stringify(profile({ name: 'Three' })));
    expect(loadProfile().name).toBe('Three');
    // Slot 1 is broken and slot 2 is the first empty one, so a save goes to slot 3 (the first ok).
    expect(saveProfile(profile({ name: 'Three', achievements: ['b'] }))).toBe(true);
    expect(storage.items.get(slot(1))).toBe(BROKEN[0]);
    storage.items.delete(slot(3));
    expect(loadProfile()).toEqual(withId(defaultProfile()));
    expect(saveProfile(profile({ achievements: ['c'] }))).toBe(true);
    expect(storage.items.get(slot(1))).toBe(BROKEN[0]);
    expect(JSON.parse(storage.items.get(slot(2))!).achievements).toEqual(['c']);
  });
});

test('a selection that turned broken is skipped; with every slot broken nothing is saved', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'One' })));
    storage.items.set(slot(2), JSON.stringify(profile({ name: 'Two' })));
    selectSlot(2);
    storage.items.set(slot(2), BROKEN[1]);
    expect(getSelectedSlot()).toBeNull();
    expect(loadProfile().name).toBe('One');
    for (let n = 1; n <= 6; n++) storage.items.set(slot(n), BROKEN[0]);
    expect(loadProfile()).toEqual(defaultProfile());
    expect(saveProfile(profile())).toBe(false);
    expect(states()).toEqual(Array(6).fill('broken'));
  });
});

test('rename trims, takes 1 to 40 characters, keeps the rest and needs an ok slot', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'Old', lastPlayed: 7 })));
    expect(renameSlot(1, '  New name ').ok).toBe(true);
    expect(listSlots()[0]).toMatchObject({ summary: { name: 'New name', lastPlayed: 7 } });
    const before = storage.items.get(slot(1));
    for (const name of ['', '   ', 'x'.repeat(41)]) expect(renameSlot(1, name).ok).toBe(false);
    expect(renameSlot(2, 'Nobody').ok).toBe(false);
    expect(renameSlot(9, 'Nobody').ok).toBe(false);
    expect(storage.items.get(slot(1))).toBe(before);
    expect(renameSlot(1, 'x'.repeat(40)).ok).toBe(true);
  });
});

test('duplicate copies an ok slot into the first empty slot', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'Src', tanks: [enemy] })));
    storage.items.set(slot(2), BROKEN[0]);
    expect(duplicateSlot(1)).toEqual({ ok: true, slot: 3 });
    const copy = JSON.parse(storage.items.get(slot(3))!);
    expect(copy).toEqual({ ...JSON.parse(storage.items.get(slot(1))!), id: copy.id });
    // A copy is a different profile.
    expect(copy.id.length).toBeGreaterThan(0);
    expect(copy.id).not.toBe(idOf(storage, slot(1)));
    expect(duplicateSlot(4).ok).toBe(false);
  });
});

test('duplicate is refused when no slot is empty, and when the source is not ok', () => {
  withStorage((storage) => {
    for (let n = 1; n <= 6; n++)
      storage.items.set(slot(n), JSON.stringify(profile({ name: `P${n}` })));
    expect(duplicateSlot(1)).toEqual({ ok: false, reason: 'Every slot is in use.' });
    expect(states()).toEqual(Array(6).fill('ok'));
    deleteSlot(6);
    storage.items.set(slot(2), BROKEN[0]);
    expect(duplicateSlot(2).ok).toBe(false);
    expect(states()[5]).toBe('empty');
  });
});

test('deleting the selected slot unselects it; load then picks the first ok slot', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), BROKEN[0]);
    storage.items.set(slot(2), JSON.stringify(profile({ name: 'Two' })));
    storage.items.set(slot(3), JSON.stringify(profile({ name: 'Three' })));
    selectSlot(3);
    expect(deleteSlot(3)).toBe(true);
    expect(storage.items.has(slot(3))).toBe(false);
    expect(getSelectedSlot()).toBeNull();
    expect(storage.items.has(SELECTED)).toBe(false);
    expect(loadProfile().name).toBe('Two');
    // Deleting another slot keeps the selection.
    selectSlot(2);
    deleteSlot(5);
    expect(getSelectedSlot()).toBe(2);
    expect(deleteSlot(0)).toBe(false);
  });
});

test('deleting the selected slot with every other slot empty makes load start at slot 1', () => {
  withStorage((storage) => {
    selectSlot(4);
    deleteSlot(4);
    expect(states()).toEqual(Array(6).fill('empty'));
    expect(loadProfile()).toEqual(withId(defaultProfile()));
    expect(saveProfile(profile({ name: 'Fresh' }))).toBe(true);
    expect(listSlots()[0]).toMatchObject({ state: 'ok', summary: { name: 'Fresh' } });
  });
});

test('export gives a safe lower-case file name and the file text of the profile', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'My Tank: v2!', tanks: [enemy] })));
    const file = exportSlot(1)!;
    expect(file.filename).toBe('my-tank-v2.soapprofile');
    expect(profileFromFile(file.text)).toMatchObject({
      ok: true,
      profile: { name: 'My Tank: v2!' },
    });
    expect(exportSlot(2)).toBeNull();
    expect(exportSlot(0)).toBeNull();
  });
  expect(profileFileName('Ada')).toBe('ada.soapprofile');
  expect(profileFileName('!!!')).toBe('profile.soapprofile');
  expect(profileFileName('Ünï cödé')).toBe('n-c-d.soapprofile');
});

test('export then import gives an equal profile in another slot', () => {
  withStorage((storage) => {
    const original = profile({
      name: 'Round',
      lastPlayed: 42,
      progression: [STARTER, STARTER],
      tanks: [enemy],
      achievements: ['Tank Creator'],
      favoriteTanks: ['L10000001', 'avatar-3'],
      nextTankId: 10000009,
    });
    storage.items.set(slot(1), JSON.stringify(original));
    const file = exportSlot(1)!;
    expect(importIntoSlot(5, file.text)).toEqual({ ok: true });
    expect(storage.items.has(slot(5))).toBe(true);
    // Equal except the id: an import is a different profile.
    const imported = JSON.parse(exportSlot(5)!.text);
    expect(imported).toEqual({ ...JSON.parse(file.text), id: imported.id });
    expect(imported.id).not.toBe(JSON.parse(file.text).id);
    expect(listSlots()[4]).toEqual({
      slot: 5,
      state: 'ok',
      summary: { name: 'Round', lastPlayed: 42, highestLevel: 1, savedTanks: 1 },
    });
  });
});

test('importing a version 1 file upgrades it', () => {
  withStorage((storage) => {
    expect(importIntoSlot(2, v1()).ok).toBe(true);
    expect(JSON.parse(storage.items.get(slot(2))!)).toMatchObject({
      version: 12,
      name: 'Player',
      lastPlayed: null,
    });
  });
});

test('a bad file or a used slot changes nothing and gives the reason', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'Keep' })));
    const before = new Map(storage.items);
    const cases: [string, string][] = [
      ['{nope', 'not valid JSON'],
      ['[1]', 'not a profile'],
      [JSON.stringify({ ...profile(), version: 13 }), 'newer version'],
      ['x'.repeat(PROFILE_FILE_MAX_CHARS + 1), 'too big'],
    ];
    for (const [text, reason] of cases) {
      const result = importIntoSlot(2, text);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.reason).toContain(reason);
    }
    expect(importIntoSlot(1, profileToFile(profile())).ok).toBe(false);
    expect(importIntoSlot(7, profileToFile(profile())).ok).toBe(false);
    expect(storage.items).toEqual(before);
  });
});

test('a read that throws makes the slot unavailable: no write, import, select, copy or delete', () => {
  withStorage((storage) => {
    // Slot 2 holds a record from a newer game; its reads throw while writes would work.
    const hidden = JSON.stringify({ ...profile({ name: 'Hidden' }), version: 13 });
    storage.items.set(slot(2), hidden);
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'One' })));
    storage.failGetKeys = new Set([slot(2)]);
    expect(states()).toEqual(['ok', 'unavailable', 'empty', 'empty', 'empty', 'empty']);
    expect(saveSlot(2, profile())).toBe(false);
    expect(importIntoSlot(2, profileToFile(profile())).ok).toBe(false);
    expect(selectSlot(2).ok).toBe(false);
    expect(renameSlot(2, 'x').ok).toBe(false);
    expect(duplicateSlot(2).ok).toBe(false);
    expect(deleteSlot(2)).toBe(false);
    expect(exportSlot(2)).toBeNull();
    // A copy never lands in an unavailable slot: the first empty one is slot 3.
    expect(duplicateSlot(1)).toEqual({ ok: true, slot: 3 });
    expect(storage.items.get(slot(2))).toBe(hidden);
    expect(storage.items.has(SELECTED)).toBe(false);
  });
});

test('with every read throwing, the game runs on a default, never saves and writes nothing', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'Hidden' })));
    const before = new Map(storage.items);
    storage.failGet = true;
    expect(states()).toEqual(Array(6).fill('unavailable'));
    expect(getSelectedSlot()).toBeNull();
    expect(loadSelectedProfile()).toEqual({ profile: defaultProfile(), slot: null });
    expect(loadProfile()).toEqual(defaultProfile());
    expect(saveProfile(profile({ name: 'Overwrite' }))).toBe(false);
    expect(saveSlot(1, profile())).toBe(false);
    expect(selectSlot(1).ok).toBe(false);
    expect(renameSlot(1, 'x').ok).toBe(false);
    expect(importIntoSlot(1, profileToFile(profile())).ok).toBe(false);
    expect(exportSlot(1)).toBeNull();
    expect(deleteSlot(1)).toBe(false);
    expect(storage.items).toEqual(before);
  });
});

test('blocked writes and removals return failure', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'One' })));
    storage.failSet = true;
    expect(loadProfile().name).toBe('One');
    expect(saveProfile(profile())).toBe(false);
    expect(saveSlot(1, profile())).toBe(false);
    expect(selectSlot(1).ok).toBe(false);
    expect(renameSlot(1, 'x').ok).toBe(false);
    expect(importIntoSlot(2, profileToFile(profile())).ok).toBe(false);
    storage.failRemove = true;
    expect(deleteSlot(1)).toBe(false);
    expect(storage.items.size).toBe(1);
  });
});

test('a game is bound to the slot it loaded: a tab that changes the selection does not redirect saves', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'One' })));
    storage.items.set(slot(2), JSON.stringify(profile({ name: 'Two' })));
    selectSlot(1);
    expect(loadSelectedProfile()).toMatchObject({ slot: 1, profile: { name: 'One' } });
    // Another tab selects slot 2.
    selectSlot(2);
    const two = storage.items.get(slot(2));
    expect(saveSelectedProfile(profile({ name: 'One', achievements: ['m'] }))).toBe(true);
    expect(JSON.parse(storage.items.get(slot(1))!).achievements).toEqual(['m']);
    expect(storage.items.get(slot(2))).toBe(two);
    // A fresh load rebinds to the new selection.
    expect(loadSelectedProfile()).toMatchObject({ slot: 2, profile: { name: 'Two' } });
    expect(saveProfile(profile({ name: 'Two', achievements: ['n'] }))).toBe(true);
    expect(JSON.parse(storage.items.get(slot(2))!).achievements).toEqual(['n']);
    expect(JSON.parse(storage.items.get(slot(1))!).achievements).toEqual(['m']);
  });
});

test('a save is refused when its slot was deleted elsewhere, and the delete stays', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'One' })));
    storage.items.set(slot(2), JSON.stringify(profile({ name: 'Two' })));
    selectSlot(1);
    loadSelectedProfile();
    // Another tab deletes slot 1 (and so unselects it) and selects slot 2.
    expect(deleteSlot(1)).toBe(true);
    selectSlot(2);
    const two = storage.items.get(slot(2));
    expect(saveSelectedProfile(profile({ name: 'One' }))).toBe(false);
    expect(saveProfile(profile({ name: 'One' }))).toBe(false);
    expect(storage.items.has(slot(1))).toBe(false);
    expect(storage.items.get(slot(2))).toBe(two);
  });
});

test('a save is refused when its slot turned broken, became unreadable, or nothing was loaded', () => {
  withStorage((storage) => {
    expect(saveProfile(profile())).toBe(false);
    expect(saveSelectedProfile(profile())).toBe(false);
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'One' })));
    loadSelectedProfile();
    storage.items.set(slot(1), BROKEN[1]);
    expect(saveSelectedProfile(profile())).toBe(false);
    expect(storage.items.get(slot(1))).toBe(BROKEN[1]);
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'One' })));
    storage.failGetKeys = new Set([slot(1)]);
    expect(saveSelectedProfile(profile())).toBe(false);
    storage.failGetKeys = undefined;
    expect(saveSelectedProfile(profile())).toBe(true);
    // After a session ends nothing saves until the next load.
    endSession();
    expect(saveSelectedProfile(profile())).toBe(false);
  });
});

test('an in-memory default session never saves, even when a slot frees up later', () => {
  withStorage((storage) => {
    for (let n = 1; n <= 6; n++) storage.items.set(slot(n), BROKEN[0]);
    expect(loadSelectedProfile()).toEqual({ profile: defaultProfile(), slot: null });
    deleteSlot(3);
    expect(saveSelectedProfile(profile())).toBe(false);
    expect(storage.items.has(slot(3))).toBe(false);
  });
});

test('a new profile is created by the first save into the empty slot it loaded, once', () => {
  withStorage((storage) => {
    expect(loadSelectedProfile().slot).toBe(1);
    expect(saveSelectedProfile(profile({ name: 'Fresh' }))).toBe(true);
    expect(saveSelectedProfile(profile({ name: 'Fresh', achievements: ['a'] }))).toBe(true);
    // Deleted elsewhere after it existed: refused.
    deleteSlot(1);
    expect(saveSelectedProfile(profile())).toBe(false);
    expect(storage.items.size).toBe(0);
    // Loaded empty, but another tab filled the slot before the first save: refused.
    expect(loadSelectedProfile().slot).toBe(1);
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'Theirs' })));
    expect(saveSelectedProfile(profile({ name: 'Mine' }))).toBe(false);
    expect(JSON.parse(storage.items.get(slot(1))!).name).toBe('Theirs');
  });
});

test('selecting an empty slot whose selection cannot be written leaves the slot empty', () => {
  withStorage((storage) => {
    storage.failSetKeys = new Set([SELECTED]);
    const result = selectSlot(3, 5);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toContain('selection');
    expect(storage.items.size).toBe(0);
    expect(states()[2]).toBe('empty');
  });
});

test('selecting an ok slot whose selection cannot be written puts its record back', () => {
  withStorage((storage) => {
    const raw = JSON.stringify(profile({ name: 'Two', lastPlayed: 1 }));
    storage.items.set(slot(2), raw);
    storage.failSetKeys = new Set([SELECTED]);
    expect(selectSlot(2, 99).ok).toBe(false);
    expect(storage.items.get(slot(2))).toBe(raw);
    expect(storage.items.has(SELECTED)).toBe(false);
  });
});

test('deleting the selected slot clears the selection first; if that fails nothing is removed', () => {
  withStorage((storage) => {
    selectSlot(2);
    const raw = storage.items.get(slot(2));
    storage.failRemoveKeys = new Set([SELECTED]);
    expect(deleteSlot(2)).toBe(false);
    expect(storage.items.get(slot(2))).toBe(raw);
    expect(getSelectedSlot()).toBe(2);
    // If the record removal then fails, the selection is put back and the failure is reported.
    storage.failRemoveKeys = new Set([slot(2)]);
    expect(deleteSlot(2)).toBe(false);
    expect(storage.items.get(slot(2))).toBe(raw);
    expect(storage.items.get(SELECTED)).toBe('2');
    expect(getSelectedSlot()).toBe(2);
    storage.failRemoveKeys = undefined;
    expect(deleteSlot(2)).toBe(true);
    expect(storage.items.size).toBe(0);
  });
});

test('the selected slot is never reported when it is empty, broken, unavailable or out of range', () => {
  withStorage((storage) => {
    storage.items.set(slot(2), JSON.stringify(profile()));
    storage.items.set(slot(4), BROKEN[0]);
    storage.items.set(slot(5), JSON.stringify(profile()));
    const pick = (value: string) => {
      storage.items.set(SELECTED, value);
      return getSelectedSlot();
    };
    expect(pick('2')).toBe(2);
    expect(pick('3')).toBeNull();
    expect(pick('4')).toBeNull();
    expect(pick('0')).toBeNull();
    expect(pick('7')).toBeNull();
    expect(pick('abc')).toBeNull();
    storage.failGetKeys = new Set([slot(5)]);
    expect(pick('5')).toBeNull();
  });
});

test('a broken slot is exported byte for byte under a broken file name', () => {
  withStorage((storage) => {
    const texts = [
      '  {not json é\n',
      '',
      JSON.stringify({ ...profile(), version: 13 }, null, 4),
      JSON.stringify({ ...profile(), version: 1, tanks: 'x' }) + '\n\n',
    ];
    texts.forEach((text, i) => storage.items.set(slot(i + 1), text));
    // The last one is version 1 with an upgrade chain that throws, so it is broken (failed).
    const failing = {
      steps: [
        () => {
          throw new Error('boom');
        },
      ],
      current: 2,
    };
    for (let n = 1; n <= 4; n++) {
      expect(exportSlot(n, failing)).toEqual({
        filename: `profile-${n}-broken.soapprofile`,
        text: texts[n - 1],
      });
    }
    expect(exportSlot(5, failing)).toBeNull();
  });
});

test('a stored value nested 200,000 deep never makes listing or loading throw', () => {
  withStorage((storage) => {
    const depth = 200_000;
    const deep = `${'['.repeat(depth)}${']'.repeat(depth)}`;
    storage.items.set(slot(1), `{"version":2,"extra":${deep}}`);
    storage.items.set(slot(2), deep);
    storage.items.set(slot(3), JSON.stringify(profile({ name: 'Three' })));
    expect(() => listSlots()).not.toThrow();
    expect(states().slice(0, 3)).toEqual(['broken', 'broken', 'ok']);
    expect(loadSelectedProfile()).toMatchObject({ slot: 3 });
    const imported = importIntoSlot(4, `{"version":2,"extra":${deep}}`);
    expect(imported.ok).toBe(false);
    expect(!imported.ok && typeof imported.reason).toBe('string');
    expect(storage.items.has(slot(4))).toBe(false);
  });
}, 30000);

test('writes that fail leave the stored text as it was', () => {
  withStorage((storage) => {
    const raw = JSON.stringify(profile({ name: 'Keep' }));
    storage.items.set(slot(1), raw);
    storage.failSet = true;
    expect(selectSlot(1).ok).toBe(false);
    expect(renameSlot(1, 'Other').ok).toBe(false);
    expect(duplicateSlot(1).ok).toBe(false);
    expect(storage.items.get(slot(1))).toBe(raw);
  });
});

test('a save never overwrites a different profile that now sits in the slot', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'first', name: 'First' })));
    const tabA = loadSelectedProfile();
    expect(tabA.profile.id).toBe('first');
    // Tab B deletes slot 1 and imports another profile into it.
    const other = profile({ id: 'file-id', name: 'Other', achievements: ['kept'] });
    expect(deleteSlot(1)).toBe(true);
    expect(importIntoSlot(1, profileToFile(other))).toEqual({ ok: true });
    const stored = storage.items.get(slot(1))!;
    // Tab A's next save is refused: the slot is ok, but it holds a different profile.
    expect(saveSelectedProfile({ ...tabA.profile, name: 'Overwrite' })).toBe(false);
    expect(storage.items.get(slot(1))).toBe(stored);
    expect(JSON.parse(stored).name).toBe('Other');
  });
});

test('a save of the same profile goes through and keeps its id', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'first', name: 'First' })));
    const loaded = loadSelectedProfile();
    expect(saveSelectedProfile({ ...loaded.profile, name: 'Renamed in play' })).toBe(true);
    expect(saveSelectedProfile({ ...loaded.profile, name: 'Again' })).toBe(true);
    expect(JSON.parse(storage.items.get(slot(1))!)).toMatchObject({ id: 'first', name: 'Again' });
  });
});

test('a record without an id gets one in memory at load and stores it only with a save', () => {
  withStorage((storage) => {
    const raw = v1();
    storage.items.set(slot(1), raw);
    const loaded = loadSelectedProfile();
    expect(loaded.profile.id.length).toBeGreaterThan(0);
    expect(loaded.profile.id.length).toBeLessThanOrEqual(64);
    // Loading wrote nothing, and a second tab replacing the record is still caught.
    expect(storage.items.get(slot(1))).toBe(raw);
    expect(saveSelectedProfile(loaded.profile)).toBe(true);
    expect(idOf(storage, slot(1))).toBe(loaded.profile.id);
    // A new profile in an empty slot gets an id at load, stored by the first save.
    storage.items.clear();
    const fresh = loadSelectedProfile();
    expect(fresh.profile.id.length).toBeGreaterThan(0);
    expect(storage.items.size).toBe(0);
    expect(saveSelectedProfile(fresh.profile)).toBe(true);
    expect(idOf(storage, slot(1))).toBe(fresh.profile.id);
  });
});

test('a record that has no id yet is not overwritten by another profile either', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), v1());
    const loaded = loadSelectedProfile();
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'someone-else', name: 'Else' })));
    expect(saveSelectedProfile(loaded.profile)).toBe(false);
    expect(idOf(storage, slot(1))).toBe('someone-else');
  });
});

test('two tabs on the same record without an id agree on its id, so both keep saving', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), v1());
    const tabA = loadSelectedProfile();
    // Tab B loaded the same text, got the same id and saved first.
    const tabB = loadSelectedProfile();
    expect(tabB.profile.id).toBe(tabA.profile.id);
    expect(saveSelectedProfile({ ...tabB.profile, name: 'Saved by B' })).toBe(true);
    // Tab A's session: the record had no id at load, and now holds the id A also made.
    storage.items.set(slot(1), v1());
    const again = loadSelectedProfile();
    storage.items.set(
      slot(1),
      JSON.stringify(profile({ id: again.profile.id, name: 'Saved by B' })),
    );
    expect(saveSelectedProfile({ ...again.profile, name: 'Saved by A' })).toBe(true);
    expect(JSON.parse(storage.items.get(slot(1))!).name).toBe('Saved by A');
  });
});

test('a browser without crypto.randomUUID still loads, saves, copies and imports', () => {
  withStorage((storage) => {
    const original = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
    try {
      const fresh = loadSelectedProfile();
      expect(fresh.profile.id.length).toBeGreaterThan(0);
      expect(fresh.profile.id.length).toBeLessThanOrEqual(64);
      expect(saveSelectedProfile(fresh.profile)).toBe(true);
      const copy = duplicateSlot(1);
      expect(copy.ok).toBe(true);
      expect(importIntoSlot(3, profileToFile(profile({ id: 'file-id' })))).toEqual({ ok: true });
      const ids = [1, 2, 3].map((n) => idOf(storage, slot(n)));
      expect(new Set(ids).size).toBe(3);
    } finally {
      if (original) Object.defineProperty(crypto, 'randomUUID', original);
    }
  });
});

test('saving into a slot with a profile that has no id keeps the id stored there', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'first', name: 'First' })));
    const loaded = loadSelectedProfile();
    expect(saveSlot(1, { ...profile({ name: 'Updated' }), id: '' })).toBe(true);
    expect(idOf(storage, slot(1))).toBe('first');
    expect(saveSelectedProfile({ ...loaded.profile, name: 'Still mine' })).toBe(true);
  });
});

test('duplicate and import always give the new record a fresh id', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'source', name: 'Src' })));
    expect(duplicateSlot(1)).toEqual({ ok: true, slot: 2 });
    const file = exportSlot(1)!;
    expect(JSON.parse(file.text).id).toBe('source');
    expect(importIntoSlot(3, file.text)).toEqual({ ok: true });
    const ids = [1, 2, 3].map((n) => idOf(storage, slot(n)));
    expect(ids[0]).toBe('source');
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((id) => id.length >= 1 && id.length <= 64)).toBe(true);
  });
});

test('import refuses when the slot is filled while the file is being read', () => {
  withStorage((storage) => {
    const mine = JSON.stringify(profile({ id: 'mine', name: 'Mine' }));
    // A version 1 file runs the upgrade step, which is where "another tab" fills the slot.
    const chain = {
      steps: [
        (stored: Record<string, unknown>) => {
          storage.items.set(slot(3), mine);
          return { ...stored, name: 'Imported', lastPlayed: null };
        },
      ],
      current: 2,
    };
    expect(importIntoSlot(3, v1(), chain)).toEqual({
      ok: false,
      reason: 'That slot is no longer empty.',
    });
    expect(storage.items.get(slot(3))).toBe(mine);
  });
});

test('duplicate refuses when the target is filled between the check and the write', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'source', name: 'Src' })));
    const mine = JSON.stringify(profile({ id: 'mine', name: 'Mine' }));
    let reads = 0;
    storage.onGet = (key) => {
      // The first read of slot 2 finds the empty target; the next one is right before the write.
      if (key === slot(2) && ++reads === 2) storage.items.set(slot(2), mine);
    };
    expect(duplicateSlot(1)).toEqual({ ok: false, reason: 'That slot is no longer empty.' });
    expect(storage.items.get(slot(2))).toBe(mine);
  });
});

// ---- Second review of the profile selector (2026-12-03) ----

test('loadSlot loads exactly the slot it is given, whatever the shared selection says', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'one', name: 'One' })));
    storage.items.set(slot(2), JSON.stringify(profile({ id: 'two', name: 'Two' })));
    // The player pressed Play on slot 1 ...
    expect(selectSlot(1).ok).toBe(true);
    // ... and while the artwork loaded, another tab selected slot 2.
    expect(selectSlot(2).ok).toBe(true);
    // Re-reading the shared selection (what the shell did) would now open the wrong profile.
    expect(loadSelectedProfile().slot).toBe(2);
    // Loading the chosen slot opens slot 1 and binds the session to it.
    const loaded = loadSlot(1);
    expect(loaded).toMatchObject({ slot: 1, profile: { id: 'one', name: 'One' } });
    expect(getSessionId()).toBe('one');
    const two = storage.items.get(slot(2));
    expect(saveBound({ ...loaded!.profile, achievements: ['mine'] })).toBe(true);
    expect(JSON.parse(storage.items.get(slot(1))!).achievements).toEqual(['mine']);
    expect(storage.items.get(slot(2))).toBe(two); // nothing of it went into the other tab's slot
    // The same through the profile service the shell uses.
    expect(loadProfileOfSlot(1)).toMatchObject({ id: 'one', name: 'One' });
    expect(loadProfileOfSlot(2)).toMatchObject({ id: 'two', name: 'Two' });
  });
});

test('loadSlot gives a new default profile for an empty slot, writes nothing and refuses the rest', () => {
  withStorage((storage) => {
    storage.items.set(slot(2), BROKEN[0]);
    storage.items.set(slot(4), JSON.stringify(profile({ id: 'four', name: 'Four' })));
    storage.failGetKeys = new Set([slot(5)]);
    expect(loadSlot(3)).toMatchObject({ slot: 3, profile: { name: 'Player' } });
    expect(getSessionId()).not.toBeNull();
    expect(storage.items.size).toBe(2); // loading wrote nothing
    // A slot that does not load is refused and leaves nothing bound.
    expect(loadSlot(2)).toBeNull();
    expect(getSessionId()).toBeNull();
    expect(loadSlot(3)).not.toBeNull();
    expect(loadSlot(5)).toBeNull(); // unreadable
    expect(getSessionId()).toBeNull();
    for (const bad of [0, 7, 1.5, NaN]) expect(loadSlot(bad)).toBeNull();
    expect(loadProfileOfSlot(2)).toBeNull();
    expect(storage.items.get(slot(2))).toBe(BROKEN[0]);
    // The in-memory profile never saves, whatever the storage does.
    expect(loadProfileOfSlot(null)).toEqual(defaultProfile());
    expect(getSessionId()).toBeNull();
    expect(saveBound(loadInMemoryProfile())).toBe(false);
  });
});

test('a save is refused for a profile whose id is not the id of the bound game', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'a', name: 'A' })));
    storage.items.set(slot(2), JSON.stringify(profile({ id: 'b', name: 'B' })));
    // A mutation (a tank import) started under profile A ...
    const underA = loadSlot(1)!.profile;
    // ... and the player switched to profile B before it finished.
    const underB = loadSlot(2)!.profile;
    const stored = storage.items.get(slot(2));
    expect(saveBound({ ...underA, tanks: [enemy] })).toBe(false);
    expect(saveBoundProfile({ ...underA, tanks: [enemy] })).toBe(false);
    expect(storage.items.get(slot(2))).toBe(stored);
    expect(JSON.parse(storage.items.get(slot(1))!).tanks).toEqual([]);
    // A profile without an id is refused too: it is not the bound game's profile.
    expect(saveBound({ ...underB, id: '' })).toBe(false);
    expect(storage.items.get(slot(2))).toBe(stored);
    // The bound game's own profile still saves.
    expect(saveBound({ ...underB, tanks: [enemy] })).toBe(true);
    expect(JSON.parse(storage.items.get(slot(2))!)).toMatchObject({ id: 'b' });
    expect(JSON.parse(storage.items.get(slot(2))!).tanks).toHaveLength(1);
  });
});

test('a delete is refused when the slot holds something else than what the dialog named', () => {
  withStorage((storage) => {
    storage.items.set(slot(2), JSON.stringify(profile({ id: 'first', name: 'Ian' })));
    const named = readSlots()[1].expect!;
    expect(named).toEqual({ state: 'ok', id: 'first' });
    // Another tab deleted "first" and uploaded another profile into the same slot.
    storage.items.set(slot(2), JSON.stringify(profile({ id: 'second', name: 'Ian' })));
    const replacement = storage.items.get(slot(2));
    expect(deleteExpecting(2, named)).toEqual({
      ok: false,
      changed: true,
      reason: 'That slot changed, so nothing was deleted.',
    });
    expect(storage.items.get(slot(2))).toBe(replacement);
    // The same profile is deleted; so is one that only changed its contents (same id).
    storage.items.set(slot(2), JSON.stringify(profile({ id: 'first', name: 'Renamed' })));
    expect(deleteExpecting(2, named)).toEqual({ ok: true });
    expect(storage.items.has(slot(2))).toBe(false);
    // A slot that is empty now was changed too (the profile named is gone already).
    expect(deleteExpecting(2, named)).toMatchObject({ ok: false, changed: true });
  });
});

test('a broken slot is only deleted while it still holds the exact text the dialog named', () => {
  withStorage((storage) => {
    storage.items.set(slot(3), BROKEN[0]);
    const named = readSlots()[2].expect!;
    expect(named).toEqual({ state: 'broken', raw: BROKEN[0] });
    // Changed to other broken text, to a profile that loads, or emptied: refused each time.
    storage.items.set(slot(3), BROKEN[1]);
    expect(deleteExpecting(3, named)).toMatchObject({ ok: false, changed: true });
    storage.items.set(slot(3), JSON.stringify(profile({ id: 'new', name: 'New' })));
    expect(deleteExpecting(3, named)).toMatchObject({ ok: false, changed: true });
    expect(storage.items.has(slot(3))).toBe(true);
    storage.items.set(slot(3), BROKEN[0]);
    expect(deleteExpecting(3, named)).toEqual({ ok: true });
    expect(storage.items.has(slot(3))).toBe(false);
  });
});

test('a failing delete is not reported as a changed slot, and an unreadable slot is refused', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'one', name: 'One' })));
    const named = readSlots()[0].expect!;
    storage.failRemoveKeys = new Set([slot(1)]);
    expect(deleteExpecting(1, named)).toMatchObject({ ok: false, changed: false });
    expect(storage.items.has(slot(1))).toBe(true);
    storage.failRemoveKeys = undefined;
    storage.failGetKeys = new Set([slot(1)]);
    expect(readSlots()[0].expect).toBeNull(); // nothing can be expected of an unreadable slot
    expect(deleteExpecting(1, named)).toMatchObject({ ok: false, changed: false });
    expect(deleteExpecting(0, named)).toMatchObject({ ok: false, changed: false });
  });
});

test('a record without an id is named by its text, and a delete of it goes through', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), v1());
    const named = readSlots()[0].expect!;
    expect(named).toMatchObject({ state: 'ok' });
    expect(deleteExpecting(1, named)).toEqual({ ok: true });
  });
});

test('Play starts a slot that loads even when the stamp cannot be written', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'one', name: 'One' })));
    const before = storage.items.get(slot(1));
    storage.failSet = true; // quota: every write fails
    expect(playSlot(1)).toEqual({
      ok: true,
      choice: { slot: 1, saved: false, expect: { state: 'ok', id: 'one' } },
    });
    expect(storage.items.get(slot(1))).toBe(before); // nothing was changed
    // The shell then loads that slot, and its profile is the stored one.
    expect(loadProfileOfSlot(1)).toMatchObject({ id: 'one', name: 'One' });
    // With a working store the stamp is written.
    storage.failSet = false;
    expect(playSlot(1, 99)).toEqual({
      ok: true,
      choice: { slot: 1, saved: true, expect: { state: 'ok', id: 'one' } },
    });
    expect(JSON.parse(storage.items.get(slot(1))!).lastPlayed).toBe(99);
    expect(getLastUsedSlot()).toBe(1);
  });
});

test('an in-memory game (no slot can be read) never saves', () => {
  withStorage((storage) => {
    const inMemory = loadProfileOfSlot(null)!;
    expect(inMemory).toEqual(defaultProfile());
    expect(saveBoundProfile(inMemory)).toBe(false); // nothing is bound, so no write is made
    expect(storage.items.size).toBe(0);
  });
});

test('Play still refuses a slot that cannot be played at all', () => {
  withStorage((storage) => {
    storage.items.set(slot(2), BROKEN[0]);
    storage.failGetKeys = new Set([slot(4)]);
    expect(playSlot(2)).toMatchObject({ ok: false });
    expect(playSlot(4)).toMatchObject({ ok: false });
    expect(playSlot(0)).toMatchObject({ ok: false });
    expect(storage.items.get(slot(2))).toBe(BROKEN[0]);
    expect(getLastUsedSlot()).toBeNull();
  });
});

// ---- Every action names the record it means (third review, 2026-12-03) ----

const ANN: SlotExpectation = { state: 'ok', id: 'ann' };
const putAnn = (storage: Fake) =>
  storage.items.set(slot(1), JSON.stringify(profile({ id: 'ann', name: 'Ann' })));
/** Another tab deletes Ann and imports Bob into the same slot. */
const replaceWithBob = (storage: Fake) =>
  storage.items.set(slot(1), JSON.stringify(profile({ id: 'bob', name: 'Bob' })));

test('Play and the load behind it refuse a replacement profile', () => {
  withStorage((storage) => {
    putAnn(storage);
    const choice = playExpecting(1, ANN, 5);
    expect(choice).toMatchObject({ ok: true, choice: { slot: 1, saved: true, expect: ANN } });
    // While the artwork loads, another tab puts Bob into slot 1.
    replaceWithBob(storage);
    const bob = storage.items.get(slot(1));
    expect(loadOfSlotExpecting(1, ANN)).toBeNull();
    expect(getSessionId()).toBeNull();
    expect(loadExpecting(1, ANN)).toBeNull();
    // Pressing Play on the stale row is refused too, and nothing is stamped or selected.
    expect(playExpecting(1, ANN, 9)).toEqual({
      ok: false,
      changed: true,
      reason: 'That profile changed. Choose again.',
    });
    expect(storage.items.get(slot(1))).toBe(bob);
    // An empty slot that was filled meanwhile is refused as well.
    expect(playExpecting(2, { state: 'empty' })).toMatchObject({ ok: true });
    storage.items.set(slot(3), JSON.stringify(profile({ id: 'x', name: 'X' })));
    expect(loadExpecting(3, { state: 'empty' })).toBeNull();
    expect(playExpecting(3, { state: 'empty' })).toMatchObject({ ok: false, changed: true });
  });
});

test('Rename changes only the profile it was asked about', () => {
  withStorage((storage) => {
    putAnn(storage);
    replaceWithBob(storage);
    const bob = storage.items.get(slot(1));
    expect(renameExpecting(1, 'Renamed', ANN)).toMatchObject({ ok: false, changed: true });
    expect(storage.items.get(slot(1))).toBe(bob);
    expect(renameExpecting(1, 'Robert', { state: 'ok', id: 'bob' })).toEqual({ ok: true });
    expect(JSON.parse(storage.items.get(slot(1))!).name).toBe('Robert');
  });
});

test('Duplicate copies only the profile it was asked about', () => {
  withStorage((storage) => {
    putAnn(storage);
    replaceWithBob(storage);
    expect(duplicateExpecting(1, ANN)).toMatchObject({ ok: false, changed: true });
    expect(storage.items.has(slot(2))).toBe(false);
    expect(duplicateExpecting(1, { state: 'ok', id: 'bob' })).toEqual({ ok: true, slot: 2 });
    expect(JSON.parse(storage.items.get(slot(2))!).name).toBe('Bob');
  });
});

test('Download gives the file of the profile it was asked about, not of a replacement', () => {
  withStorage((storage) => {
    putAnn(storage);
    expect(exportExpecting(1, ANN)).toMatchObject({ filename: 'ann.soapprofile' });
    replaceWithBob(storage);
    expect(exportExpecting(1, ANN)).toBeNull();
    expect(exportExpecting(1, { state: 'ok', id: 'bob' })).toMatchObject({
      filename: 'bob.soapprofile',
    });
    // A broken slot is named by its exact text; another broken text is refused.
    storage.items.set(slot(2), BROKEN[0]);
    expect(exportExpecting(2, { state: 'broken', raw: BROKEN[0] })).toMatchObject({
      text: BROKEN[0],
    });
    expect(exportExpecting(2, { state: 'broken', raw: `${BROKEN[0]} ` })).toBeNull();
    expect(exportExpecting(3, ANN)).toBeNull();
  });
});

test('a save never lowers the stored highest level (a stale tab on the same profile)', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'ann', highestLevel: 0 })));
    // Two tabs on the same profile: the session is the one of tab A.
    const tabA = loadExpecting(1, ANN)!.profile;
    // Tab B reaches level 2 and saves.
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'ann', highestLevel: 2 })));
    // Tab A saves its older snapshot: the rest of its profile is stored, the level stays.
    expect(saveBound({ ...tabA, achievements: ['A'], highestLevel: 1 })).toBe(true);
    const stored = JSON.parse(storage.items.get(slot(1))!);
    expect(stored.highestLevel).toBe(2);
    expect(stored.achievements).toEqual(['A']);
    // A higher level is stored as given.
    expect(saveBound({ ...tabA, highestLevel: 3 })).toBe(true);
    expect(JSON.parse(storage.items.get(slot(1))!).highestLevel).toBe(3);
  });
});

test('a new profile that could not be written is created by a later save, if the slot is still empty', () => {
  withStorage((storage) => {
    storage.failSet = true;
    const played = playExpecting(3, { state: 'empty' });
    expect(played).toEqual({
      ok: true,
      choice: { slot: 3, saved: false, expect: { state: 'empty' } },
    });
    expect(storage.items.size).toBe(0);
    // The game starts on that empty slot and stays bound to it.
    const loaded = loadOfSlotExpecting(3, { state: 'empty' })!;
    expect(loaded).toMatchObject({ name: 'Player' });
    expect(saveBoundProfile(loaded)).toBe(false); // storage still fails: the notice stays
    storage.failSet = false;
    expect(saveBoundProfile({ ...loaded, achievements: ['kept'] })).toBe(true);
    expect(JSON.parse(storage.items.get(slot(3))!)).toMatchObject({
      id: loaded.id,
      achievements: ['kept'],
    });
    // After that the slot holds the record and further saves go on.
    expect(saveBoundProfile({ ...loaded, achievements: ['more'] })).toBe(true);
  });
});

test('a new profile that could not be written is not saved over someone else who filled the slot', () => {
  withStorage((storage) => {
    storage.failSet = true;
    expect(playExpecting(3, { state: 'empty' })).toMatchObject({ ok: true });
    const loaded = loadOfSlotExpecting(3, { state: 'empty' })!;
    storage.failSet = false;
    storage.items.set(slot(3), JSON.stringify(profile({ id: 'other', name: 'Other' })));
    const other = storage.items.get(slot(3));
    expect(saveBoundProfile(loaded)).toBe(false);
    expect(storage.items.get(slot(3))).toBe(other);
  });
});

test('the summary shows the stored highest level, which a fresh run does not lower', () => {
  withStorage((storage) => {
    storage.items.set(
      slot(1),
      JSON.stringify(profile({ id: 'one', highestLevel: 4, progression: [STARTER] })),
    );
    expect(listSlots()[0]).toMatchObject({ summary: { highestLevel: 4 } });
    // A record that never stored it shows what its progression shows.
    const { highestLevel: _h, ...legacy } = profile({ progression: [STARTER, STARTER, STARTER] });
    storage.items.set(slot(2), JSON.stringify(legacy));
    expect(listSlots()[1]).toMatchObject({ summary: { highestLevel: 2 } });
  });
});

test('readSlotTanks gives the own tanks of every readable slot, and nothing for the others', () => {
  withStorage((storage) => {
    expect(readSlotTanks()).toEqual([]);
    storage.items.set(slot(1), JSON.stringify(profile({ id: 'one', name: 'One', tanks: [enemy] })));
    storage.items.set(slot(3), '{not json');
    storage.items.set(slot(4), JSON.stringify(profile({ id: 'four', name: 'Four' })));
    const found = readSlotTanks();
    expect(found.map((s) => [s.slot, s.name, s.tanks.map((t) => t.id)])).toEqual([
      [1, 'One', [enemy.id]],
      [4, 'Four', []],
    ]);
  });
});
