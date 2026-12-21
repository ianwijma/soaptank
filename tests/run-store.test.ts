import { expect, test } from 'bun:test';
import {
  IDBFactory,
  IDBObjectStore as FakeObjectStore,
  IDBTransaction as FakeTransaction,
} from 'fake-indexeddb';
import { deleteSlot, saveSlot, slotExpectation } from '../src/game/services/profile-slots';
import { defaultProfile } from '../src/game/core/profile-validation';
import { runSaves } from '../src/game/services/run-saves';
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

test('expire removes an old save but keeps one written after the cutoff', async () => {
  const { store } = setup();
  await store.write(1, { level: 1 });
  await store.write(2, { level: 2 });
  // Slot 1 expires with a cutoff after its write; slot 2 is "written after the decision".
  const before = Date.now() + 1000;
  expect(await store.expire(1, before)).toBe(true);
  expect(await store.read(1)).toEqual({ status: 'none' });
  expect(await store.expire(2, Date.now() - 60_000)).toBe(true);
  expect(await store.read(2)).toEqual(current(2));
});

test('expire queued before a fresh write does not remove that write', async () => {
  const { store } = setup();
  await store.write(1, { level: 1 });
  const cutoff = Date.now() - 1;
  await new Promise((resolve) => setTimeout(resolve, 5));
  const fresh = store.write(1, { level: 9 });
  const expired = store.expire(1, cutoff);
  await Promise.all([fresh, expired]);
  expect(await store.read(1)).toEqual(current(9));
});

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

test('a slot with nothing readable says so', async () => {
  const { factory, store } = setup();
  await store.write(1, { level: 1 });
  await putRaw(factory, '1.current', '{damaged');
  expect(await store.read(1)).toEqual({ status: 'unreadable' });
  // Nothing behind it: asked for the backup alone, the slot holds none.
  expect(await store.read(1, 'backup')).toEqual({ status: 'none' });
});

test('remove takes the current checkpoint and the backup', async () => {
  const { factory, store } = setup();
  await store.write(1, { level: 1 });
  await store.write(1, { level: 2 });
  expect(await store.remove(1)).toBe(true);
  expect(await store.read(1)).toEqual({ status: 'none' });
  await putRaw(factory, '1.current', '{damaged');
  expect(await store.read(1)).toEqual({ status: 'unreadable' });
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

test('a blocked open reports failure, its late success is closed, and the next try works', async () => {
  const { factory } = setup();
  const request = {} as IDBOpenDBRequest;
  let stuck = true;
  const blocked = { open: () => request } as unknown as globalThis.IDBFactory;
  // The timeout is far away: only the blocked event can end the wait.
  const store = createRunStore(() => (stuck ? blocked : factory), 60_000);
  const written = store.write(1, { level: 1 });
  const read = store.read(1);
  request.onblocked!({} as IDBVersionChangeEvent);
  expect(await written).toBe(false);
  expect(await read).toEqual({ status: 'failed' });
  let closed = false;
  Object.assign(request, { result: { close: () => (closed = true) } });
  request.onsuccess!({} as Event);
  expect(closed).toBe(true);
  stuck = false;
  expect(await store.write(1, { level: 1 })).toBe(true);
});

test('an open that never answers times out, and a later call tries again', async () => {
  const { factory } = setup();
  // A connection that never closes holds up a delete, and every open queues behind that delete.
  const holder = await new Promise<IDBDatabase>((resolve) => {
    const open = factory.open('soaptank.runs', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('runs');
    open.onsuccess = () => resolve(open.result);
  });
  const deleted = new Promise((resolve) => {
    factory.deleteDatabase('soaptank.runs').onsuccess = resolve;
  });
  const store = createRunStore(() => factory, 20);
  expect(await store.write(1, { level: 1 })).toBe(false);
  expect(await store.read(1)).toEqual({ status: 'failed' });
  expect(await store.remove(1)).toBe(false);
  holder.close();
  await deleted;
  expect(await store.write(1, { level: 2 })).toBe(true);
  expect(await store.read(1)).toEqual(current(2));
});

/** Runs one write while storing the new current checkpoint goes wrong in the given way. */
async function failingWrite(fail: (put: () => IDBRequest, store: IDBObjectStore) => IDBRequest) {
  const { factory, store } = setup();
  await store.write(1, { level: 1 });
  await store.write(1, { level: 2 });
  const prototype = FakeObjectStore.prototype as unknown as IDBObjectStore;
  const put = prototype.put;
  // The move to backup goes through; only the new current one fails.
  prototype.put = function (value, key) {
    const real = () => put.call(this, value, key);
    return key === '1.current' ? fail(real, this) : real();
  };
  try {
    expect(await store.write(1, { level: 3 })).toBe(false);
  } finally {
    prototype.put = put;
  }
  // Both checkpoints are as they were.
  expect(await store.read(1)).toEqual(current(2));
  await putRaw(factory, '1.current', '{damaged');
  expect(await store.read(1)).toEqual(backup(1));
}

test('a put that throws aborts the transaction itself', async () => {
  const prototype = FakeTransaction.prototype;
  const abort = prototype.abort;
  let aborts = 0;
  prototype.abort = function () {
    aborts++;
    abort.call(this);
  };
  try {
    await failingWrite(() => {
      throw new Error('DataError');
    });
  } finally {
    prototype.abort = abort;
  }
  // Not left to escape from the event handler.
  expect(aborts).toBe(1);
});

test('a transaction that aborts after the requests were made changes nothing', async () => {
  // A full disk: the put is taken, and the transaction aborts afterwards.
  await failingWrite((put) => {
    const request = put();
    request.onsuccess = () => request.transaction!.abort();
    return request;
  });
});

test('a request that fails later aborts the whole write', async () => {
  await failingWrite((_, store) => store.add('x', '1.current'));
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
    // A save still waiting behind a write in flight must not arrive after the delete.
    saveSlot(2, defaultProfile());
    runSaves.write(2, { level: 1 } as never);
    runSaves.write(2, { level: 2 } as never);
    expect(deleteSlot(2, slotExpectation(2)!).ok).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await runStore.read(2)).toEqual({ status: 'none' });
  } finally {
    for (const [name, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as unknown as Record<string, unknown>)[name];
    }
  }
});
