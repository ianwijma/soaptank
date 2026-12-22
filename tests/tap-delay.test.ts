import { expect, test } from 'bun:test';
import { DelayedPick, TAP_PICK_DELAY_MS, type PickTimers } from '../src/components/tap-delay';

// Fake timers: `advance` runs what is due, `cleared` counts the cancelled ones.
function fakeTimers() {
  let now = 0;
  let next = 1;
  const queue = new Map<number, { at: number; run: () => void }>();
  const timers: PickTimers = {
    set(run, ms) {
      const id = next++;
      queue.set(id, { at: now + ms, run });
      return id;
    },
    clear(handle) {
      queue.delete(handle as number);
    },
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, item] of [...queue]) {
      if (item.at <= now) {
        queue.delete(id);
        item.run();
      }
    }
  };
  return { timers, advance, size: () => queue.size };
}

test('the pick is made once, after the delay', () => {
  const { timers, advance } = fakeTimers();
  const delayed = new DelayedPick(timers);
  let picks = 0;
  expect(delayed.start(() => picks++)).toBe(true);
  expect(delayed.pending).toBe(true);
  advance(TAP_PICK_DELAY_MS - 1);
  expect(picks).toBe(0);
  advance(1);
  expect(picks).toBe(1);
  expect(delayed.pending).toBe(false);
  advance(5000);
  expect(picks).toBe(1);
});

test('a second start while one waits is refused: a double tap picks once', () => {
  const { timers, advance } = fakeTimers();
  const delayed = new DelayedPick(timers);
  let picks = 0;
  expect(delayed.start(() => picks++)).toBe(true);
  advance(200);
  expect(delayed.start(() => picks++)).toBe(false);
  advance(TAP_PICK_DELAY_MS);
  expect(picks).toBe(1);
});

test('cancel drops the pick and clears the timer', () => {
  const { timers, advance, size } = fakeTimers();
  const delayed = new DelayedPick(timers);
  let picks = 0;
  delayed.start(() => picks++);
  delayed.cancel();
  expect(delayed.pending).toBe(false);
  expect(size()).toBe(0);
  advance(TAP_PICK_DELAY_MS * 2);
  expect(picks).toBe(0);
  // Cancelling with nothing waiting is harmless.
  delayed.cancel();
});

test('it can start again after it fired or was cancelled', () => {
  const { timers, advance } = fakeTimers();
  const delayed = new DelayedPick(timers);
  let picks = 0;
  delayed.start(() => picks++);
  advance(TAP_PICK_DELAY_MS);
  expect(delayed.start(() => picks++)).toBe(true);
  delayed.cancel();
  expect(delayed.start(() => picks++)).toBe(true);
  advance(TAP_PICK_DELAY_MS);
  expect(picks).toBe(2);
});
