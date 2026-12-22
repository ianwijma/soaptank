import { expect, test } from 'bun:test';
import {
  START_FAILED_KEY,
  StartFailureMark,
  deviceStartError,
  startFailureMark,
  thrownStartError,
} from '../src/game/services/start-failure';

// The mark of a failed start: what makes a failure a "failed retry" (step 2a, section 2).

function fakeStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

test('the first failure is not a retry; the second of the same attempt is', () => {
  const storage = fakeStorage();
  const mark = new StartFailureMark(() => storage);
  expect(mark.failed()).toBeNull();
  expect(mark.recordFailure('device')).toBe(false);
  expect(storage.items.get(START_FAILED_KEY)).toBe('device');
  expect(mark.recordFailure('device')).toBe(true);
  expect(mark.recordFailure('device')).toBe(true);
});

test('a reload keeps it: a new mark on the same storage finds the failure', () => {
  const storage = fakeStorage();
  expect(new StartFailureMark(() => storage).recordFailure('device')).toBe(false);
  // The page is loaded again: new objects, the tab's storage is the same.
  expect(new StartFailureMark(() => storage).recordFailure('device')).toBe(true);
});

test('another attempt does not count: a run failure is no retry of the device check', () => {
  const mark = new StartFailureMark(() => fakeStorage());
  expect(mark.recordFailure('run')).toBe(false);
  expect(mark.failed()).toBe('run');
  expect(mark.recordFailure('device')).toBe(false);
  expect(mark.failed()).toBe('device');
  expect(mark.recordFailure('run')).toBe(false);
});

test('success of the same attempt clears the mark, success of another one does not', () => {
  const storage = fakeStorage();
  const mark = new StartFailureMark(() => storage);
  mark.recordFailure('device');
  mark.recordSuccess('run');
  expect(mark.failed()).toBe('device');
  mark.recordSuccess('device');
  expect(mark.failed()).toBeNull();
  expect(storage.items.has(START_FAILED_KEY)).toBe(false);
  // After that the next failure is a first failure again.
  expect(mark.recordFailure('device')).toBe(false);
});

test('rubbish in the storage is no mark', () => {
  const storage = fakeStorage();
  storage.items.set(START_FAILED_KEY, 'maybe');
  const mark = new StartFailureMark(() => storage);
  expect(mark.failed()).toBeNull();
  expect(mark.recordFailure('device')).toBe(false);
});

test('without storage the mark is kept in memory', () => {
  const mark = new StartFailureMark(() => null);
  expect(mark.recordFailure('device')).toBe(false);
  expect(mark.recordFailure('device')).toBe(true);
  mark.recordSuccess('device');
  expect(mark.failed()).toBeNull();
});

test('storage that throws is memory only, and never throws out', () => {
  const broken = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
  const mark = new StartFailureMark(() => broken);
  expect(mark.recordFailure('device')).toBe(false);
  expect(mark.recordFailure('device')).toBe(true);
  mark.recordSuccess('device');
  expect(mark.recordFailure('device')).toBe(false);
});

test('the tab mark is built on sessionStorage, which Bun does not have: memory only', () => {
  expect(startFailureMark.failed()).toBeNull();
});

// What a failed start keeps for the report (step 3).

const facts = {
  webgl2: true,
  shader: false,
  shaderLog: 'ERROR: 0:12: syntax',
  renderer: 'ANGLE (Apple M1)',
};

test('a failed device check keeps its shader log and graphics chip name', () => {
  expect(deviceStartError(facts)).toEqual({ kind: 'device', error: null, ...facts });
  // No context at all: nothing to keep but that fact.
  expect(
    deviceStartError({ webgl2: false, shader: false, shaderLog: '', renderer: '' }),
  ).toMatchObject({
    kind: 'device',
    webgl2: false,
  });
});

test('a thrown error is kept as it is, with the chip the check read before it', () => {
  const error = new Error('artwork failed');
  expect(thrownStartError(error, facts)).toEqual({ kind: 'thrown', error, ...facts });
  // Anything can be thrown, and the check may not have run.
  expect(thrownStartError('text')).toEqual({
    kind: 'thrown',
    error: 'text',
    webgl2: false,
    shaderLog: '',
    renderer: '',
  });
});
