import { expect, test } from 'bun:test';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { deleteSlot, saveSlot, slotExpectation } from '../src/game/services/profile-slots';
import { defaultProfile } from '../src/game/core/profile-validation';
import { createRunStore, runStore, type RunRead } from '../src/game/services/run-store';

/** A fresh in-memory IndexedDB and a store on it. */
function setup() {
  const factory = new IDBFactory() as unknown as globalThis.IDBFactory;
  return { factory, store: createRunStore(() => factory) };
}

/** Writes a record behind the store's back, to stand for a damaged one. */
function putRaw(factory: globalThis.IDBFactory, key: string, value: unknown) {
  return new Promise<void>((resolve, reject) => {
    const open = factory.open('soaptank.runs');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const transaction = open.result.transaction('runs', 'readwrite');
      transaction.objectStore('runs').put(value, key);
      transaction.oncomplete = () => {
        open.result.close();
        resolve();
      };
    };
  });
}

const found = (level: number, source: 'current' | 'backup'): RunRead => ({
  status: 'ok',
  checkpoint: { level },
  source,
});
const current = (level: number) => found(level, 'current');
const backup = (level: number) => found(level, 'backup');

test('a slot without a save reads as none', async () => {
  expect(await setup().store.read(1)).toEqual({ status: 'none' });
});

test('a written checkpoint is read back, and another store sees it', async () => {
  const { factory, store } = setup();
  const checkpoint = { level: 2, list: [1, 'a', null, true], nested: { x: 0.5 } };
  expect(await store.write(1, checkpoint)).toBe(true);
  expect(await createRunStore(() => factory).read(1)).toEqual({
    status: 'ok',
    checkpoint,
    source: 'current',
  });
});

test('slots do not share saves', async () => {
  const { store } = setup();
  await store.write(1, { level: 1 });
  await store.write(2, { level: 2 });
  await store.remove(1);
  expect(await store.read(1)).toEqual({ status: 'none' });
  expect(await store.read(2)).toEqual(current(2));
});

test('a new checkpoint moves the current one to backup, and only one backup is kept', async () => {
  const { factory, store } = setup();
  for (const level of [1, 2, 3]) await store.write(1, { level });
  expect(await store.read(1)).toEqual(current(3));
  await putRaw(factory, '1.current', '{damaged');
  expect(await store.read(1)).toEqual(backup(2));
});

test('the backup is read when the current checkpoint is missing or not text', async () => {
  const { factory, store } = setup();
  await store.write(1, { level: 1 });
  await store.write(1, { level: 2 });
  await putRaw(factory, '1.current', { level: 9 });
  expect(await store.read(1)).toEqual(backup(1));
  await putRaw(factory, '1.current', undefined);
  expect(await store.read(1)).toEqual(backup(1));
});

test('writing over an unreadable current checkpoint keeps the good backup', async () => {
  const { factory, store } = setup();
  await store.write(1, { level: 1 });
  await store.write(1, { level: 2 });
  await putRaw(factory, '1.current', '{damaged');
  await store.write(1, { level: 3 });
  await putRaw(factory, '1.current', '{damaged');
  expect(await store.read(1)).toEqual(backup(1));
});

test('nothing usable reads as none', async () => {
  const { factory, store } = setup();
  await store.write(1, { level: 1 });
  await putRaw(factory, '1.current', '{damaged');
  expect(await store.read(1)).toEqual({ status: 'none' });
});

test('remove takes the current checkpoint and the backup', async () => {
  const { factory, store } = setup();
  await store.write(1, { level: 1 });
  await store.write(1, { level: 2 });
  expect(await store.remove(1)).toBe(true);
  expect(await store.read(1)).toEqual({ status: 'none' });
  await putRaw(factory, '1.current', '{damaged');
  expect(await store.read(1)).toEqual({ status: 'none' });
});

test('calls take effect in the order made, with the value as it was then', async () => {
  const { store } = setup();
  const checkpoint = { level: 1 };
  const first = store.write(1, checkpoint);
  checkpoint.level = 2;
  const second = store.write(1, checkpoint);
  checkpoint.level = 3;
  expect(await store.read(1)).toEqual(current(2));
  expect([await first, await second]).toEqual([true, true]);
  void store.write(1, checkpoint);
  void store.remove(1);
  expect(await store.read(1)).toEqual({ status: 'none' });
});

test('a value that is not JSON is refused and changes nothing', async () => {
  const { store } = setup();
  await store.write(1, { level: 1 });
  const loop: { self?: unknown } = {};
  loop.self = loop;
  for (const value of [undefined, () => 1, loop, 1n])
    expect(await store.write(1, value)).toBe(false);
  expect(await store.read(1)).toEqual(current(1));
});

test('without IndexedDB every call reports failure', async () => {
  const stores = [
    createRunStore(() => undefined),
    createRunStore(() => {
      throw new Error('SecurityError');
    }),
  ];
  for (const store of stores) {
    expect(await store.write(1, { level: 1 })).toBe(false);
    expect(await store.read(1)).toEqual({ status: 'failed' });
    expect(await store.remove(1)).toBe(false);
  }
});

test('a failed open is tried again on the next call', async () => {
  const { factory } = setup();
  let blocked = true;
  const store = createRunStore(() => (blocked ? undefined : factory));
  expect(await store.write(1, { level: 1 })).toBe(false);
  blocked = false;
  expect(await store.write(1, { level: 1 })).toBe(true);
});

test('a write that fails half way leaves both checkpoints as they were', async () => {
  const { factory, store } = setup();
  await store.write(1, { level: 1 });
  await store.write(1, { level: 2 });
  const put = IDBObjectStore.prototype.put;
  // The move to backup goes through; storing the new current one fails.
  IDBObjectStore.prototype.put = function (value, key) {
    if (key === '1.current') throw new Error('QuotaExceededError');
    return put.call(this, value, key);
  };
  try {
    expect(await store.write(1, { level: 3 })).toBe(false);
  } finally {
    IDBObjectStore.prototype.put = put;
  }
  expect(await store.read(1)).toEqual(current(2));
  await putRaw(factory, '1.current', '{damaged');
  expect(await store.read(1)).toEqual(backup(1));
});

test('deleting a profile slot removes its run save and no other', async () => {
  const items = new Map<string, string>();
  const previous = {
    localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
    indexedDB: Object.getOwnPropertyDescriptor(globalThis, 'indexedDB'),
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    },
  });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new IDBFactory() });
  try {
    saveSlot(2, defaultProfile());
    await runStore.write(2, { level: 2 });
    await runStore.write(3, { level: 3 });
    // A refused delete keeps the run save.
    expect(deleteSlot(2, { state: 'empty' }).ok).toBe(false);
    expect(await runStore.read(2)).toEqual(current(2));
    expect(deleteSlot(2, slotExpectation(2)!).ok).toBe(true);
    expect(await runStore.read(2)).toEqual({ status: 'none' });
    expect(await runStore.read(3)).toEqual(current(3));
  } finally {
    for (const [name, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as unknown as Record<string, unknown>)[name];
    }
  }
});
