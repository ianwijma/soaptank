import { beforeEach, expect, test } from 'bun:test';
import {
  parsePhotoreal,
  PHOTOREAL_OFF,
  type PhotorealSwitch,
} from '../src/game/core/photoreal-switch';
import {
  readPhotorealStored,
  resetPhotorealSwitch,
  writePhotorealStored,
} from '../src/game/services/photoreal-store';

test('the switch parses the address and the stored value', () => {
  const on: PhotorealSwitch = { on: true, depth: null, film: 'sprite', store: '1' };
  const rows: [string, string | null, PhotorealSwitch][] = [
    ['', null, PHOTOREAL_OFF],
    ['?photoreal=1', null, on],
    ['photoreal=1', null, on],
    ['', '1', on],
    ['?other=1', '1', on],
    ['?photoreal=0', '1', PHOTOREAL_OFF],
    ['?photoreal=0&depth=40', null, PHOTOREAL_OFF],
    ['?photoreal=2', null, PHOTOREAL_OFF],
    ['?photoreal=2', '1', on],
    ['', 'yes', PHOTOREAL_OFF],
    ['?depth=40', null, PHOTOREAL_OFF],
    ['?photoreal=1&depth=40', null, { ...on, depth: 40 }],
    ['?depth=60', '1', { ...on, depth: 60 }],
    ['?photoreal=1&depth=0', null, { ...on, depth: 0 }],
    ['?photoreal=1&depth=30', null, on],
    ['?photoreal=1&depth=-20', null, on],
    ['?photoreal=1&depth=abc', null, on],
    ['?photoreal=1&film=shader', null, { ...on, film: 'shader' }],
    ['?photoreal=1&film=sprite', null, on],
    ['?photoreal=1&film=other', null, on],
  ];
  for (const [search, stored, expected] of rows)
    expect([search, stored, parsePhotoreal(search, stored)]).toEqual([search, stored, expected]);
});

test('without the switch the answer holds no depth, no film change and clears the store', () => {
  expect(PHOTOREAL_OFF).toEqual({ on: false, depth: null, film: 'sprite', store: null });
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

beforeEach(() => {
  resetPhotorealSwitch();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = new MemoryStorage();
});

test('the store keeps and clears the switch, and never throws', () => {
  expect(readPhotorealStored()).toBeNull();
  writePhotorealStored('1');
  expect(readPhotorealStored()).toBe('1');
  writePhotorealStored(null);
  expect(readPhotorealStored()).toBeNull();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = {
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
  expect(readPhotorealStored()).toBeNull();
  expect(() => writePhotorealStored('1')).not.toThrow();
  expect(() => writePhotorealStored(null)).not.toThrow();
});
