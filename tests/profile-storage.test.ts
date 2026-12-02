import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import type { Profile } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import {
  defaultProfile,
  exportDesign,
  importDesign,
  loadProfile,
  saveProfile,
} from '../src/game/services/profile';

// Characterization of what a profile record holds and how loading treats it. The tests seed the
// old single key `soaptank.profile.v1`, which loading moves to slot 1 (`SLOT_1`), where saves go.
const KEY = 'soaptank.profile.v1';
const SLOT_1 = 'soaptank.profile.v1.1';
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
      removeItem: (key: string) => void storage.items.delete(key),
    },
  });
  try {
    run(storage);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}
/** Starts again with only the old key, as a browser that has not met the slots yet. */
function seed(storage: FakeStorage, raw: string) {
  storage.items.clear();
  storage.items.set(KEY, raw);
}
const enemy = { ...STARTER, id: 'L10000001', name: 'Saved enemy', avatar: false };
function filledProfile(): Profile {
  return {
    ...defaultProfile(),
    creatorHelpSeen: true,
    progression: [STARTER],
    tanks: [STARTER, enemy],
    settings: {
      ...DEFAULT_SETTINGS,
      zoom: 0.65,
      efficient: true,
      h1: 'ArrowUp',
      h6: 'KeyE',
    },
    achievements: ['Tank Creator'],
    nextTankId: 10000002,
  };
}

test('saving writes one JSON record under the slot key with these fields', () => {
  withStorage((storage) => {
    expect(saveProfile(filledProfile())).toBe(true);
    expect([...storage.items.keys()]).toEqual([SLOT_1]);
    const stored = JSON.parse(storage.items.get(SLOT_1)!);
    expect(Object.keys(stored).sort()).toEqual(
      [
        'version',
        'name',
        'lastPlayed',
        'secondaryHelpSeen',
        'tankViewerHelpSeen',
        'creatorHelpSeen',
        'progression',
        'tanks',
        'settings',
        'achievements',
        'nextTankId',
      ].sort(),
    );
    expect(stored.version).toBe(2);
    // No speed is stored, efficient is never stored on, and all six bindings are kept.
    expect(stored.settings).toEqual({
      zoom: 0.65,
      sound: true,
      music: true,
      shake: true,
      quality: 'high',
      efficient: false,
      h1: 'ArrowUp',
      h2: 'KeyS',
      h3: 'KeyA',
      h4: 'KeyD',
      h5: 'KeyP',
      h6: 'KeyE',
    });
    expect(stored.tanks.map((tank: { id: string }) => tank.id)).toEqual([STARTER.id, enemy.id]);
  });
});

test('a saved profile loads back with its tanks, progression, achievements and bindings', () => {
  withStorage(() => {
    saveProfile(filledProfile());
    expect(loadProfile()).toEqual({
      ...filledProfile(),
      settings: { ...filledProfile().settings, efficient: false },
    });
  });
});

test('a record saved with the removed speed options keeps everything and saves without them', () => {
  withStorage((storage) => {
    const old = { ...filledProfile(), settings: { ...filledProfile().settings, fps: 65 } };
    storage.items.set(KEY, JSON.stringify(old));
    const profile = loadProfile();
    expect(profile).toEqual({
      ...filledProfile(),
      settings: { ...filledProfile().settings, efficient: false },
    });
    expect(saveProfile(profile)).toBe(true);
    const stored = JSON.parse(storage.items.get(SLOT_1)!);
    expect(stored.version).toBe(2);
    expect(stored.settings).not.toHaveProperty('fps');
    expect(stored.settings).not.toHaveProperty('mainFps');
  });
});

test('missing, unreadable, invalid or other-version records reset to the default profile', () => {
  withStorage((storage) => {
    expect(loadProfile()).toEqual(defaultProfile());
    for (const raw of ['', '{not json', 'null', '42', '[]']) {
      seed(storage, raw);
      expect(loadProfile()).toEqual(defaultProfile());
    }
    // Any version other than 1 or 2 gives the default profile in memory (the stored text stays).
    for (const version of [0, 3, '1', undefined]) {
      seed(storage, JSON.stringify({ ...filledProfile(), version }));
      expect(loadProfile()).toEqual(defaultProfile());
    }
    seed(storage, JSON.stringify(filledProfile()));
    storage.failGet = true;
    expect(loadProfile()).toEqual(defaultProfile());
  });
});

test('loading keeps valid entries only and caps tanks at 200, progression at 7, achievements at 30', () => {
  withStorage((storage) => {
    const broken = { ...STARTER, parts: [] };
    storage.items.set(
      KEY,
      JSON.stringify({
        version: 1,
        secondaryHelpSeen: 1,
        creatorHelpSeen: true,
        tanks: [broken, ...Array(205).fill(enemy)],
        progression: [broken, ...Array(9).fill(STARTER)],
        achievements: [7, ...Array.from({ length: 35 }, (_, i) => `medal ${i}`)],
        settings: { fps: 12, quality: 'ultra', h2: 'NotAKey', h3: 'ShiftRight', sound: 'no' },
        nextTankId: 1.5,
      }),
    );
    const profile = loadProfile();
    expect([profile.tanks.length, profile.progression.length, profile.achievements.length]).toEqual(
      [200, 7, 30],
    );
    // The invalid first entry is dropped before the cap, so the cap keeps only valid ones.
    expect(profile.tanks).toEqual(Array(200).fill(enemy));
    expect(profile.progression).toEqual(Array(7).fill(STARTER));
    expect(profile.achievements[0]).toBe('medal 0');
    expect([profile.secondaryHelpSeen, profile.creatorHelpSeen]).toEqual([false, true]);
    expect(profile.settings).toEqual({ ...DEFAULT_SETTINGS, h3: 'ShiftLeft' });
    expect(profile.nextTankId).toBe(10000001);
    seed(storage, JSON.stringify({ version: 1, tanks: 'x', progression: {}, achievements: null }));
    expect(loadProfile()).toEqual(defaultProfile());
  });
});

test('a storage failure on save reports false instead of throwing', () => {
  withStorage((storage) => {
    storage.failSet = true;
    expect(saveProfile(defaultProfile())).toBe(false);
    expect(storage.items.size).toBe(0);
  });
});

test('importing returns the parsed design and rejects invalid JSON or designs', () => {
  expect(importDesign(JSON.stringify(enemy))).toEqual(enemy);
  expect(() => importDesign('{not json')).toThrow(SyntaxError);
  expect(() => importDesign(JSON.stringify({ ...enemy, classId: 7 }))).toThrow(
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
    // A version-1 record, so the failing step 1 -> 2 is the one that runs.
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
      expect(loaded).toEqual(defaultProfile());
    } finally {
      console.error = error;
    }
    expect(reported).toHaveLength(1);
    expect(storage.items.get(SLOT_1)).toBe(raw);
  });
});

test('a record newer than the game knows loads as the default profile and is not written', () => {
  withStorage((storage) => {
    const raw = JSON.stringify({ ...filledProfile(), version: 3 });
    storage.items.set(KEY, raw);
    expect(loadProfile()).toEqual(defaultProfile());
    expect(storage.items.get(SLOT_1)).toBe(raw);
  });
});
