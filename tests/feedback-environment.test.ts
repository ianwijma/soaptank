import { afterEach, expect, test } from 'bun:test';
import { browserStorage, browserStorageNames } from '../src/game/services/feedback-environment';

const globals = globalThis as Record<string, unknown>;
const saved = { caches: globals.caches, indexedDB: globals.indexedDB };
const navigatorSaved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
afterEach(() => {
  globals.caches = saved.caches;
  globals.indexedDB = saved.indexedDB;
  if (navigatorSaved) Object.defineProperty(globalThis, 'navigator', navigatorSaved);
});

const never = <T>() => new Promise<T>(() => {});

test('a cache or database lookup that never answers is left out within the bound, and says so', async () => {
  globals.caches = { keys: () => never<string[]>() };
  globals.indexedDB = { databases: () => never<{ name?: string }[]>() };
  const started = performance.now();
  expect(await browserStorageNames(20)).toEqual({ caches: [], indexedDb: [], timedOut: true });
  expect(performance.now() - started).toBeLessThan(1000);
});

test('one lookup that answers is kept while the other times out', async () => {
  globals.caches = { keys: async () => ['soaptank-abc', 'other'] };
  globals.indexedDB = { databases: () => never<{ name?: string }[]>() };
  expect(await browserStorageNames(20)).toEqual({
    caches: ['soaptank-abc', 'other'],
    indexedDb: [],
    timedOut: true,
  });
});

test('lookups that answer, throw or are missing are not a time-out', async () => {
  globals.caches = { keys: async () => ['soaptank-abc'] };
  globals.indexedDB = { databases: async () => [{ name: 'soaptank.runs' }, {}] };
  expect(await browserStorageNames(20)).toEqual({
    caches: ['soaptank-abc'],
    indexedDb: ['soaptank.runs'],
    timedOut: false,
  });
  globals.caches = {
    keys: () => {
      throw new Error('blocked');
    },
  };
  globals.indexedDB = { databases: () => Promise.reject(new Error('blocked')) };
  expect(await browserStorageNames(20)).toEqual({ caches: [], indexedDb: [], timedOut: false });
  globals.caches = undefined;
  globals.indexedDB = undefined;
  expect(await browserStorageNames(20)).toEqual({ caches: [], indexedDb: [], timedOut: false });
});

test('a storage estimate that never answers is timed-out; one that answers is read', async () => {
  const withStorage = (storage: unknown) =>
    Object.defineProperty(globalThis, 'navigator', { value: { storage }, configurable: true });
  withStorage({ estimate: () => never(), persisted: async () => true });
  expect(await browserStorage(20)).toBe('timed-out');
  withStorage({
    estimate: async () => ({ usage: 5, quota: 10 }),
    persisted: async () => true,
  });
  expect(await browserStorage(20)).toEqual({ usageBytes: 5, quotaBytes: 10, persisted: true });
  withStorage(undefined);
  expect(await browserStorage(20)).toBeUndefined();
});
