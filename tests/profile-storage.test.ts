import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import type { Profile } from '../src/game/core/types';
import { STARTER } from './fixtures/starter-new-code';
import { profileFromFile, profileToFile } from '../src/game/core/profile-file';
import { PROFILE_VERSION } from '../src/game/core/profile-upgrade';
import { normalizeDesign } from '../src/game/simulation/design-stats';
import {
  defaultProfile,
  exportDesign,
  importDesign,
  loadProfile,
  saveProfile as saveBoundProfile,
} from '../src/game/services/profile';
import { endSession, getSessionId } from '../src/game/services/profile-slots';

// These tests hold a profile made without an id and mean "the game's profile": the stand-in gives it
// the id of the bound game (what the game's own copy has). A profile of another id is refused (see
// `tests/profile-slots.test.ts`).
const saveProfile = (p: Profile) => saveBoundProfile({ ...p, id: p.id || (getSessionId() ?? '') });

/** A loaded profile carries an id the service assigned: any string. */
const withId = (p: Profile) => ({ ...p, id: expect.any(String) });

// Characterization of what `soaptank.profile.v1` holds today and how loading treats it.
const KEY = 'soaptank.profile.v1';
interface FakeStorage {
  items: Map<string, string>;
  failGet?: boolean;
  failSet?: boolean;
}
function withStorage(run: (storage: FakeStorage) => void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage: FakeStorage = { items: new Map() };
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
    },
  });
  // The module's session stays bound across tests unless it is reset: start and end unbound.
  endSession();
  try {
    run(storage);
  } finally {
    endSession();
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
function filledProfile(): Profile {
  return {
    ...defaultProfile(),
    creatorHelpSeen: true,
    progression: [STARTER],
    tanks: [STARTER, enemy],
    settings: {
      ...DEFAULT_SETTINGS,
      drawSize: 1.25,
      efficient: true,
      h1: 'ArrowUp',
      h6: 'KeyE',
    },
    achievements: ['Tank Creator'],
    favoriteTanks: ['L10000001', 'avatar-2'],
    nextTankId: 10000002,
  };
}

// Moved from `tests/creator-guide.test.ts`: the field stays in the stored profile (the old
// creator's guide is gone, E22).
test('new and legacy profiles default creator entry latch off and retain only a real boolean', () => {
  expect(defaultProfile().creatorHelpSeen).toBe(false);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let seen: unknown;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => JSON.stringify({ version: 1, creatorHelpSeen: seen }) },
  });
  try {
    expect(loadProfile().creatorHelpSeen).toBe(false);
    seen = true;
    expect(loadProfile().creatorHelpSeen).toBe(true);
    seen = 'true';
    expect(loadProfile().creatorHelpSeen).toBe(false);
  } finally {
    endSession();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('saving writes one JSON record under soaptank.profile.v1 with these fields', () => {
  withStorage((storage) => {
    // A save needs a load first: the game is bound to the slot it loaded (slot 1 is this key).
    loadProfile();
    expect(saveProfile(filledProfile())).toBe(true);
    expect([...storage.items.keys()]).toEqual([KEY]);
    const stored = JSON.parse(storage.items.get(KEY)!);
    expect(Object.keys(stored).sort()).toEqual(
      [
        'version',
        'id',
        'name',
        'lastPlayed',
        'highestLevel',
        'secondaryHelpSeen',
        'tankViewerHelpSeen',
        'creatorHelpSeen',
        'unsetKeysNoticeDismissed',
        'progression',
        'tanks',
        'enemySources',
        'settings',
        'achievements',
        'favoriteTanks',
        'subscriptions',
        'libraryChanged',
        'published',
        'nextTankId',
      ].sort(),
    );
    expect(stored.version).toBe(13);
    expect(stored.favoriteTanks).toEqual(['L10000001', 'avatar-2']);
    // No speed is stored, efficient is never stored on, and all nine bindings are kept.
    expect(stored.settings).toEqual({
      drawSize: 1.25,
      soundVolume: 1,
      musicVolume: 1,
      shake: true,
      efficient: false,
      reducedMotion: null,
      swapSticks: false,
      aimAssist: true,
      h1: 'ArrowUp',
      h2: 'KeyS',
      h3: 'KeyA',
      h4: 'KeyD',
      h5: 'KeyP',
      h6: 'KeyE',
      h7: 'Mouse0',
      h8: 'Space',
      h9: 'KeyM',
      g1: '',
      g2: '',
      g3: '',
      g4: '',
      g5: 'Pad9',
      g6: 'Pad5',
      g7: 'Pad7',
      g8: 'Pad6',
      g9: 'Pad8',
    });
    expect(stored.tanks.map((tank: { id: string }) => tank.id)).toEqual([STARTER.id, enemy.id]);
  });
});

test('a saved profile loads back with its tanks, progression, achievements and bindings', () => {
  withStorage(() => {
    loadProfile();
    saveProfile(filledProfile());
    expect(loadProfile()).toEqual(
      withId({
        ...filledProfile(),
        settings: { ...filledProfile().settings, efficient: false },
      }),
    );
  });
});

// Decision 276: a stored look, whatever it holds, is ignored and gone at the next save.
const STORED_LOOKS: [string, Record<string, unknown>][] = [
  ['classic', { look: 'classic' }],
  ['new', { look: 'new' }],
  ['a number', { look: 1 }],
  ['an object', { look: {} }],
  ['other text', { look: 'neon' }],
  ['no field', {}],
];
const EXPECTED_SETTINGS = () => ({ ...filledProfile().settings, efficient: false });

test.each(STORED_LOOKS)(
  'a stored look (%s) leaves every other setting as it is and is not saved again',
  (_name, extra) => {
    for (const version of [PROFILE_VERSION, 12, 11]) {
      const stored = {
        ...withId(filledProfile()),
        id: 'one',
        version,
        settings: { ...filledProfile().settings, ...extra },
      };
      // A stored record.
      withStorage((storage) => {
        storage.items.set(KEY, JSON.stringify(stored));
        const profile = loadProfile();
        expect(profile.settings).toEqual(EXPECTED_SETTINGS());
        expect(profile.settings).not.toHaveProperty('look');
        expect(saveProfile(profile)).toBe(true);
        expect(JSON.parse(storage.items.get(KEY)!).settings).not.toHaveProperty('look');
      });
      // An imported profile file.
      const read = profileFromFile(JSON.stringify(stored));
      expect(read.ok).toBe(true);
      if (!read.ok) return;
      expect(read.profile.settings).toEqual(EXPECTED_SETTINGS());
      expect(JSON.parse(profileToFile(read.profile)).settings).not.toHaveProperty('look');
    }
  },
);

test('reduced motion is null (the device) by default, and a chosen true or false survives a reload', () => {
  expect(DEFAULT_SETTINGS.reducedMotion).toBeNull();
  withStorage((storage) => {
    loadProfile();
    for (const chosen of [true, false]) {
      const profile = {
        ...filledProfile(),
        settings: { ...filledProfile().settings, reducedMotion: chosen },
      };
      expect(saveProfile(profile as Profile)).toBe(true);
      expect(JSON.parse(storage.items.get(KEY)!).settings.reducedMotion).toBe(chosen);
      expect(loadProfile().settings.reducedMotion).toBe(chosen);
    }
  });
});

test('a record saved with the removed speed options keeps everything and saves without them', () => {
  withStorage((storage) => {
    // A real version 1 record: no name and no last-played time yet.
    const { name: _name, lastPlayed: _lastPlayed, favoriteTanks: _fav, ...rest } = filledProfile();
    const old = { ...rest, version: 1, settings: { ...filledProfile().settings, fps: 65 } };
    storage.items.set(KEY, JSON.stringify(old));
    const profile = loadProfile();
    // An old record has no favorites; the upgrade gives it an empty list.
    expect(profile).toEqual(
      withId({
        ...filledProfile(),
        favoriteTanks: [],
        settings: { ...filledProfile().settings, efficient: false },
      }),
    );
    expect(saveProfile(profile)).toBe(true);
    const stored = JSON.parse(storage.items.get(KEY)!);
    // The version 1 save upgrades on load and is written as version 13.
    expect(stored.version).toBe(13);
    expect(stored.settings).not.toHaveProperty('fps');
    expect(stored.settings).not.toHaveProperty('mainFps');
  });
});

test('a record saved with the removed zoom setting loads, drops it and has no draw size chosen', () => {
  withStorage((storage) => {
    const { drawSize: _drawSize, ...rest } = filledProfile().settings;
    const settings = { ...rest, efficient: false, zoom: 0.65 };
    const old = { ...withId(filledProfile()), settings };
    storage.items.set(KEY, JSON.stringify(old));
    const profile = loadProfile();
    expect(profile.settings).toEqual({
      ...filledProfile().settings,
      efficient: false,
      drawSize: null,
    });
    expect(profile.tanks).toHaveLength(2);
    expect(saveProfile(profile)).toBe(true);
    const stored = JSON.parse(storage.items.get(KEY)!);
    expect(stored.settings).not.toHaveProperty('zoom');
    expect(stored.settings.drawSize).toBe(null);
    // The record is not set aside as broken: nothing but its own key.
    expect([...storage.items.keys()]).toEqual([KEY]);
  });
});

test('missing, unreadable, invalid or other-version records reset to the default profile', () => {
  withStorage((storage) => {
    expect(loadProfile()).toEqual(withId(defaultProfile()));
    for (const raw of ['', '{not json', 'null', '42', '[]']) {
      storage.items.set(KEY, raw);
      expect(loadProfile()).toEqual(withId(defaultProfile()));
    }
    // Any version other than 1 to 13 gives the default profile in memory (the stored text stays).
    for (const version of [0, 14, '1', undefined]) {
      storage.items.set(KEY, JSON.stringify({ ...filledProfile(), version }));
      expect(loadProfile()).toEqual(withId(defaultProfile()));
    }
    storage.items.set(KEY, JSON.stringify(filledProfile()));
    storage.failGet = true;
    // Nothing can be read: the default in memory, with no slot and so no id.
    expect(loadProfile()).toEqual(defaultProfile());
  });
});

test('loading keeps valid entries only and caps tanks at 200, progression at 9, achievements at 30', () => {
  withStorage((storage) => {
    const broken = { ...STARTER, parts: [] };
    storage.items.set(
      KEY,
      JSON.stringify({
        version: 1,
        secondaryHelpSeen: 1,
        creatorHelpSeen: true,
        tanks: [broken, ...Array(205).fill(enemy)],
        progression: [broken, ...Array(11).fill(STARTER)],
        achievements: [7, ...Array.from({ length: 35 }, (_, i) => `medal ${i}`)],
        settings: { fps: 12, quality: 'ultra', h2: 'NotAKey', h3: 'ShiftRight', sound: 'no' },
        nextTankId: 1.5,
      }),
    );
    const profile = loadProfile();
    expect([profile.tanks.length, profile.progression.length, profile.achievements.length]).toEqual(
      [200, 9, 30],
    );
    // The invalid first entry is dropped before the cap, so the cap keeps only valid ones.
    expect(profile.tanks).toEqual(Array(200).fill(enemy));
    expect(profile.progression).toEqual(Array(9).fill(STARTER));
    expect(profile.achievements[0]).toBe('medal 0');
    expect([profile.secondaryHelpSeen, profile.creatorHelpSeen]).toEqual([false, true]);
    expect(profile.settings).toEqual({ ...DEFAULT_SETTINGS, h3: 'ShiftLeft' });
    expect(profile.nextTankId).toBe(10000001);
    storage.items.set(
      KEY,
      JSON.stringify({ version: 1, tanks: 'x', progression: {}, achievements: null }),
    );
    expect(loadProfile()).toEqual(withId(defaultProfile()));
  });
});

test('a storage failure on save reports false instead of throwing', () => {
  withStorage((storage) => {
    loadProfile();
    storage.failSet = true;
    expect(saveProfile(defaultProfile())).toBe(false);
    expect(storage.items.size).toBe(0);
  });
});

test('importing returns the parsed design and rejects invalid JSON or designs', () => {
  expect(importDesign(JSON.stringify(enemy))).toEqual(enemy);
  expect(() => importDesign('{not json')).toThrow(SyntaxError);
  expect(() => importDesign(JSON.stringify({ ...enemy, classId: 9 }))).toThrow(
    'This file does not contain a valid local tank design.',
  );
});

test('exporting downloads indented JSON named after the design, then revokes the link', async () => {
  const originals = {
    create: URL.createObjectURL,
    revoke: URL.revokeObjectURL,
    setTimeout: globalThis.setTimeout,
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
  };
  const blobs: Blob[] = [];
  const revoked: string[] = [];
  const timers: { callback: () => void; delay: number }[] = [];
  const anchor = {
    href: '',
    download: '',
    clicks: 0,
    click() {
      this.clicks++;
    },
  };
  URL.createObjectURL = (blob: Blob) => (blobs.push(blob), 'blob:design');
  URL.revokeObjectURL = (url: string) => void revoked.push(url);
  globalThis.setTimeout = ((callback: () => void, delay: number) => {
    timers.push({ callback, delay });
    return 0;
  }) as unknown as typeof setTimeout;
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: (tag: string) => (expect(tag).toBe('a'), anchor) },
  });
  const design = { ...enemy, name: 'My tank: v2!' };
  const restore = () => {
    URL.createObjectURL = originals.create;
    URL.revokeObjectURL = originals.revoke;
    globalThis.setTimeout = originals.setTimeout;
    if (originals.document) Object.defineProperty(globalThis, 'document', originals.document);
    else Reflect.deleteProperty(globalThis, 'document');
  };
  try {
    exportDesign(design);
    expect([anchor.href, anchor.download, anchor.clicks]).toEqual([
      'blob:design',
      'My-tank--v2-.json',
      1,
    ]);
    expect(blobs[0].type).toStartWith('application/json');
    // The link stays live after the click and is only revoked when the timer fires.
    expect([revoked, timers.map((timer) => timer.delay)]).toEqual([[], [1000]]);
    timers[0].callback();
    expect(revoked).toEqual(['blob:design']);
  } finally {
    restore();
  }
  expect(await blobs[0].text()).toBe(JSON.stringify(design, null, 2));
});

test('loading upgrades an older record step by step, then validates its fields', () => {
  withStorage((storage) => {
    const log: string[] = [];
    const steps = [
      (s: Record<string, unknown>) => {
        log.push('1->2');
        return { ...s, creatorHelpSeen: true };
      },
      (s: Record<string, unknown>) => {
        log.push('2->3');
        return { ...s, nextTankId: 10000042, junk: 1 };
      },
    ];
    storage.items.set(
      KEY,
      JSON.stringify({ ...filledProfile(), version: 1, creatorHelpSeen: false }),
    );
    const loaded = loadProfile(steps, 3);
    expect(log).toEqual(['1->2', '2->3']);
    expect(loaded.version).toBe(3);
    expect(loaded.creatorHelpSeen).toBe(true);
    expect(loaded.nextTankId).toBe(10000042);
    expect(loaded.tanks).toHaveLength(2);
    expect('junk' in loaded).toBe(false);
  });
});

test('a failing step gives the default profile and leaves the stored record untouched', () => {
  withStorage((storage) => {
    // Version 1, because step 1 -> 2 only runs on a version 1 record.
    const raw = JSON.stringify({ ...filledProfile(), version: 1 });
    storage.items.set(KEY, raw);
    const error = console.error;
    const reported: unknown[][] = [];
    console.error = (...args: unknown[]) => void reported.push(args);
    try {
      const loaded = loadProfile(
        [
          () => {
            throw new Error('boom');
          },
        ],
        2,
      );
      expect(loaded).toEqual(withId(defaultProfile()));
    } finally {
      console.error = error;
    }
    expect(reported).toHaveLength(1);
    expect(storage.items.get(KEY)).toBe(raw);
  });
});

test('a record newer than the game knows loads as the default profile and is not written', () => {
  withStorage((storage) => {
    const raw = JSON.stringify({ ...filledProfile(), version: 14 });
    storage.items.set(KEY, raw);
    expect(loadProfile()).toEqual(withId(defaultProfile()));
    expect(storage.items.get(KEY)).toBe(raw);
  });
});
