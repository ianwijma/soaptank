import { beforeEach, expect, test } from 'bun:test';
import {
  parsePhotoreal,
  PHOTOREAL_AUTO,
  photorealWanted,
  type PhotorealMode,
  type PhotorealSwitch,
} from '../src/game/core/photoreal-switch';
import type { Look } from '../src/game/core/types';
import {
  markPhotorealFailed,
  photorealFailed,
  photorealIsWanted,
  photorealSwitch,
  photorealPicturesWantedNow,
  readPhotorealStored,
  resetPhotorealSwitch,
  writePhotorealStored,
} from '../src/game/services/photoreal-store';

test('the switch parses the address and the stored value', () => {
  const test_: PhotorealSwitch = { mode: 'test', depth: null, film: 'shader', store: '1' };
  const off: PhotorealSwitch = { mode: 'off', depth: null, film: 'shader', store: '0' };
  const rows: [string, string | null, PhotorealSwitch][] = [
    ['', null, PHOTOREAL_AUTO],
    ['?photoreal=1', null, test_],
    ['photoreal=1', null, test_],
    ['', '1', test_],
    ['', '0', off],
    ['?other=1', '1', test_],
    ['?photoreal=0', '1', off],
    ['?photoreal=0', null, off],
    ['?photoreal=1', '0', test_],
    ['?photoreal=0&depth=40', null, off],
    ['?photoreal=2', null, PHOTOREAL_AUTO],
    ['?photoreal=2', '1', test_],
    ['?photoreal=2', '0', off],
    ['', 'yes', PHOTOREAL_AUTO],
    ['?depth=40', null, PHOTOREAL_AUTO],
    ['?photoreal=1&depth=40', null, { ...test_, depth: 40 }],
    ['?depth=60', '1', { ...test_, depth: 60 }],
    ['?depth=60', '0', off],
    ['?photoreal=1&depth=0', null, { ...test_, depth: 0 }],
    ['?photoreal=1&depth=30', null, test_],
    ['?photoreal=1&depth=-20', null, test_],
    ['?photoreal=1&depth=abc', null, test_],
    ['?photoreal=1&film=shader', null, test_],
    ['?photoreal=1&film=sprite', null, { ...test_, film: 'sprite' }],
    ['?photoreal=1&film=other', null, test_],
    // The film choice counts in test mode only.
    ['?photoreal=0&film=sprite', null, off],
    ['?film=sprite', null, PHOTOREAL_AUTO],
  ];
  for (const [search, stored, expected] of rows)
    expect([search, stored, parsePhotoreal(search, stored)]).toEqual([search, stored, expected]);
});

test('with nothing asked the mode is auto, with no depth, no film change and nothing stored', () => {
  expect(PHOTOREAL_AUTO).toEqual({ mode: 'auto', depth: null, film: 'shader', store: null });
});

test('photoreal is never wanted in Classic; in New always in test mode, in auto unless it failed, never off', () => {
  const looks: Look[] = ['classic', 'new'];
  const rows: [PhotorealMode, Look, boolean, boolean][] = [];
  for (const look of looks) {
    for (const failed of [false, true]) {
      rows.push(['test', look, failed, look === 'new']);
      rows.push(['off', look, failed, false]);
      rows.push(['auto', look, failed, look === 'new' && !failed]);
    }
  }
  for (const [mode, look, failed, expected] of rows)
    expect([mode, look, failed, photorealWanted(mode, look, failed)]).toEqual([
      mode,
      look,
      failed,
      expected,
    ]);
});

// The store is the tab's `sessionStorage`; a test double stands in for it.
class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

const blocked = {
  getItem() {
    throw new Error('blocked');
  },
  setItem() {
    throw new Error('blocked');
  },
  removeItem() {
    throw new Error('blocked');
  },
};

beforeEach(() => {
  resetPhotorealSwitch();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = new MemoryStorage();
  delete (globalThis as { document?: unknown }).document;
  delete (globalThis as { window?: unknown }).window;
});

test('the store keeps and clears the switch, and never throws', () => {
  expect(readPhotorealStored()).toBeNull();
  writePhotorealStored('1');
  expect(readPhotorealStored()).toBe('1');
  writePhotorealStored('0');
  expect(readPhotorealStored()).toBe('0');
  writePhotorealStored(null);
  expect(readPhotorealStored()).toBeNull();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = blocked;
  expect(readPhotorealStored()).toBeNull();
  expect(() => writePhotorealStored('1')).not.toThrow();
  expect(() => writePhotorealStored(null)).not.toThrow();
});

test('the failed mark is kept in the tab, with the module variable as backup', () => {
  expect(photorealFailed()).toBe(false);
  markPhotorealFailed();
  expect(photorealFailed()).toBe(true);
  expect(sessionStorage.getItem('soaptank.photoreal.failed')).toBe('1');
  // Another page of the same tab sees the stored mark; a new tab (new storage) does not.
  resetPhotorealSwitch();
  expect(photorealFailed()).toBe(true);
  (globalThis as { sessionStorage?: unknown }).sessionStorage = new MemoryStorage();
  expect(photorealFailed()).toBe(false);
  // No storage: the mark is kept in the module and nothing throws.
  (globalThis as { sessionStorage?: unknown }).sessionStorage = blocked;
  expect(photorealFailed()).toBe(false);
  expect(() => markPhotorealFailed()).not.toThrow();
  expect(photorealFailed()).toBe(true);
});

test('a failed tab is drop-style New, and the look decides the rest', () => {
  (globalThis as { window?: unknown }).window = { location: { search: '' } };
  expect(photorealSwitch().mode).toBe('auto');
  expect(photorealIsWanted('new')).toBe(true);
  expect(photorealIsWanted('classic')).toBe(false);
  markPhotorealFailed();
  expect(photorealIsWanted('new')).toBe(false);
});

test('the choosers read the look on the page: only a named Classic look is not photoreal', () => {
  (globalThis as { window?: unknown }).window = { location: { search: '' } };
  const html = { dataset: {} as Record<string, string> };
  (globalThis as { document?: unknown }).document = { documentElement: html };
  // A page outside the game's shell names no look (decision 275).
  expect(photorealPicturesWantedNow()).toBe(true);
  html.dataset.look = 'classic';
  expect(photorealPicturesWantedNow()).toBe(false);
  html.dataset.look = 'new';
  expect(photorealPicturesWantedNow()).toBe(true);
  // The game's own failure does not change the pictures.
  markPhotorealFailed();
  expect(photorealPicturesWantedNow()).toBe(true);
});

test('test mode never brings photoreal to the Classic look; in New it stays wanted after a failure', () => {
  (globalThis as { window?: unknown }).window = { location: { search: '?photoreal=1' } };
  expect(photorealSwitch().mode).toBe('test');
  expect(photorealIsWanted('classic')).toBe(false);
  markPhotorealFailed();
  expect(photorealIsWanted('classic')).toBe(false);
  expect(photorealIsWanted('new')).toBe(true);
});
