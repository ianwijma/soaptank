import { expect, test } from 'bun:test';
import { profileFromFile, profileToFile } from '../src/game/core/profile-file';
import { defaultProfile } from '../src/game/core/profile-validation';
import type { Profile } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import {
  SLOT_COUNT,
  deleteSlot,
  duplicateSlot,
  exportSlot,
  getSelectedSlot,
  importIntoSlot,
  listSlots,
  profileFileName,
  renameSlot,
  saveSlot,
  selectSlot,
} from '../src/game/services/profile-slots';
import { loadProfile, saveProfile } from '../src/game/services/profile';

const LEGACY = 'soaptank.profile.v1';
const SELECTED = `${LEGACY}.selected`;
const slot = (n: number) => `${LEGACY}.${n}`;
interface Fake {
  items: Map<string, string>;
  failGet?: boolean;
  failSet?: boolean;
  failRemove?: boolean;
}
function withStorage(run: (storage: Fake) => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage: Fake = { items: new Map() };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => {
        if (storage.failGet) throw new Error('blocked');
        return storage.items.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        if (storage.failSet) throw new Error('quota');
        storage.items.set(key, value);
      },
      removeItem: (key: string) => {
        if (storage.failRemove) throw new Error('blocked');
        storage.items.delete(key);
      },
    },
  });
  const error = console.error;
  console.error = () => {};
  try {
    run(storage);
  } finally {
    console.error = error;
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}
const enemy = { ...STARTER, id: 'L10000001', name: 'Saved enemy', avatar: false };
function profile(over: Partial<Profile> = {}): Profile {
  return { ...defaultProfile(), ...over };
}
const v1 = (over: Record<string, unknown> = {}) => {
  const { name: _n, lastPlayed: _l, ...rest } = profile({ progression: [STARTER] });
  return JSON.stringify({ ...rest, version: 1, ...over });
};
const BROKEN = ['{not json', JSON.stringify({ ...profile(), version: 3 })];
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

test('the old key moves to slot 1 unchanged, then is removed, and upgrades on load', () => {
  withStorage((storage) => {
    const raw = v1();
    storage.items.set(LEGACY, raw);
    const loaded = loadProfile();
    expect(storage.items.get(slot(1))).toBe(raw);
    expect(storage.items.has(LEGACY)).toBe(false);
    expect(loaded).toEqual({ ...profile({ progression: [STARTER] }), name: 'Player' });
  });
});

test('the old key is left alone while slot 1 is occupied', () => {
  withStorage((storage) => {
    const mine = JSON.stringify(profile({ name: 'Mine' }));
    storage.items.set(slot(1), mine);
    storage.items.set(LEGACY, v1());
    expect(loadProfile().name).toBe('Mine');
    expect(listSlots()[0]).toMatchObject({ state: 'ok' });
    expect(storage.items.get(slot(1))).toBe(mine);
    expect(storage.items.get(LEGACY)).toBe(v1());
  });
});

test('the old key stays when the write to slot 1 fails', () => {
  withStorage((storage) => {
    storage.items.set(LEGACY, v1());
    storage.failSet = true;
    listSlots();
    expect(storage.items.has(LEGACY)).toBe(true);
    expect(storage.items.has(slot(1))).toBe(false);
  });
});

test('a failed removal of the old key is harmless', () => {
  withStorage((storage) => {
    storage.items.set(LEGACY, v1());
    storage.failRemove = true;
    expect(listSlots()[0]).toMatchObject({ state: 'ok' });
    storage.failRemove = false;
    expect(listSlots()[0]).toMatchObject({ state: 'ok' });
    expect(storage.items.get(slot(1))).toBe(v1());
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
    storage.items.set(slot(3), JSON.stringify({ ...profile(), version: 3 }));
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
      expect(saveProfile(profile({ name: 'Two', achievements: ['y'] }))).toBe(true);
      expect(loadProfile().name).toBe('Two');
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
      expect(exportSlot(1)).toBeNull();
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
    expect(storage.items.get(SELECTED)).toBe('3');
    expect(JSON.parse(storage.items.get(slot(3))!)).toMatchObject({
      version: 2,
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
    expect(loadProfile()).toEqual(profile({ name: 'Two', achievements: ['m'], lastPlayed: 55 }));
    for (const n of [0, 7, 1.5, NaN]) expect(selectSlot(n).ok).toBe(false);
    expect(getSelectedSlot()).toBe(2);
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
    expect(loadProfile()).toEqual(defaultProfile());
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
    expect(loadProfile()).toEqual(defaultProfile());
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
    expect(JSON.parse(storage.items.get(slot(3))!)).toEqual(
      JSON.parse(storage.items.get(slot(1))!),
    );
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
    expect(loadProfile()).toEqual(defaultProfile());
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
      nextTankId: 10000009,
    });
    storage.items.set(slot(1), JSON.stringify(original));
    const file = exportSlot(1)!;
    expect(importIntoSlot(5, file.text)).toEqual({ ok: true });
    expect(exportSlot(5)!.text).toBe(file.text);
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
      version: 2,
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
      [JSON.stringify({ ...profile(), version: 9 }), 'newer version'],
      ['x'.repeat(5 * 1024 * 1024 + 1), 'too big'],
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

test('blocked storage: reads count as empty, the game runs on a default, writes return false', () => {
  withStorage((storage) => {
    storage.items.set(slot(1), JSON.stringify(profile({ name: 'Hidden' })));
    storage.failGet = true;
    expect(states()).toEqual(Array(6).fill('empty'));
    expect(getSelectedSlot()).toBeNull();
    expect(loadProfile()).toEqual(defaultProfile());
    storage.failSet = true;
    expect(saveProfile(profile())).toBe(false);
    expect(saveSlot(1, profile())).toBe(false);
    expect(selectSlot(1).ok).toBe(false);
    expect(renameSlot(1, 'x').ok).toBe(false);
    expect(importIntoSlot(1, profileToFile(profile())).ok).toBe(false);
    expect(exportSlot(1)).toBeNull();
    storage.failRemove = true;
    expect(deleteSlot(1)).toBe(false);
    expect(storage.items.size).toBe(1);
  });
});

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
