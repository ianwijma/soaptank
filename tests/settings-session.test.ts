import { expect, test } from 'bun:test';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { changeSetting } from '../src/game/core/settings-screen';
import {
  defaultProfile,
  loadProfile,
  restoreSettings,
  saveProfile,
  validateSettings,
} from '../src/game/services/profile';
import { endSession } from '../src/game/services/profile-slots';

test('SaveGameData persists lower-level flags without mutating live settings', () => {
  endSession();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let stored: string | null = null;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_key: string, value: string) => {
        stored = value;
      },
    },
  });
  try {
    const chosen = { ...DEFAULT_SETTINGS, drawSize: 1.25, musicVolume: 0.4 };
    const settings = changeSetting(chosen, 'efficient', true);
    // The game's own profile (it carries the id of the bound game, which a save requires).
    const loaded = loadProfile();
    expect(saveProfile({ ...defaultProfile(), id: loaded.id, settings })).toBe(true);
    const saved = JSON.parse(stored!).settings;
    const { efficient, musicVolume, soundVolume, shake, drawSize } = saved;
    // The mute is the mode's, which is not stored: the player's volumes are.
    expect([efficient, musicVolume, soundVolume, shake, drawSize]).toEqual([
      false,
      0.4,
      1,
      false,
      1.25,
    ]);
    expect(settings.efficient).toBe(true);
    const reloaded = loadProfile().settings;
    expect([reloaded.efficient, reloaded.musicVolume]).toEqual([false, 0.4]);
  } finally {
    endSession();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
test('the removed quality field of older records is dropped and the other settings kept', () => {
  for (const quality of ['low', 'medium', 'high'])
    expect(restoreSettings({ quality, musicVolume: 0 })).toEqual({
      ...DEFAULT_SETTINGS,
      musicVolume: 0,
    });
});
test('the speed fields of older records are dropped and the other settings kept', () => {
  expect(restoreSettings({ fps: 90, mainFps: 35, efficient: true, musicVolume: 0 })).toEqual({
    ...DEFAULT_SETTINGS,
    musicVolume: 0,
  });
  expect(validateSettings({ fps: 65, efficient: true })).toEqual({
    ...DEFAULT_SETTINGS,
    efficient: true,
  });
});
