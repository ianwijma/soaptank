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

const cardA = {};
const cardB = {};

test('the pick is made once, after the delay', () => {
  const { timers, advance } = fakeTimers();
  const delayed = new DelayedPick(timers);
  let picks = 0;
  expect(delayed.start(cardA, () => picks++)).toBe(true);
  expect(delayed.pending).toBe(true);
  advance(TAP_PICK_DELAY_MS - 1);
  expect(picks).toBe(0);
  advance(1);
  expect(picks).toBe(1);
  expect(delayed.pending).toBe(false);
  advance(5000);
  expect(picks).toBe(1);
});

test('a second start by the same owner while it waits is refused: a double tap picks once', () => {
  const { timers, advance } = fakeTimers();
  const delayed = new DelayedPick(timers);
  let picks = 0;
  expect(delayed.start(cardA, () => picks++)).toBe(true);
  advance(200);
  expect(delayed.start(cardA, () => picks++)).toBe(false);
  // The first pick keeps its own time: the refused start did not restart it.
  advance(TAP_PICK_DELAY_MS - 200);
  expect(picks).toBe(1);
  advance(TAP_PICK_DELAY_MS);
  expect(picks).toBe(1);
});

test('a start by another owner cancels the waiting pick: tap A then B picks only B, after its own delay', () => {
  const { timers, advance, size } = fakeTimers();
  const delayed = new DelayedPick(timers);
  const picked: string[] = [];
  expect(delayed.start(cardA, () => picked.push('A'))).toBe(true);
  advance(300);
  expect(delayed.start(cardB, () => picked.push('B'))).toBe(true);
  expect(size()).toBe(1);
  // A's original time passes: nothing.
  advance(TAP_PICK_DELAY_MS - 300);
  expect(picked).toEqual([]);
  // B's own delay since its tap.
  advance(300);
  expect(picked).toEqual(['B']);
  advance(5000);
  expect(picked).toEqual(['B']);
});

test('cancel by an owner drops only its own pick', () => {
  const { timers, advance, size } = fakeTimers();
  const delayed = new DelayedPick(timers);
  const picked: string[] = [];
  delayed.start(cardB, () => picked.push('B'));
  // Card A going away must not drop B's pick.
  delayed.cancel(cardA);
  expect(delayed.pending).toBe(true);
  expect(size()).toBe(1);
  advance(TAP_PICK_DELAY_MS);
  expect(picked).toEqual(['B']);
  // B going away drops its own.
  delayed.start(cardB, () => picked.push('B2'));
  delayed.cancel(cardB);
  expect(delayed.pending).toBe(false);
  expect(size()).toBe(0);
  advance(TAP_PICK_DELAY_MS * 2);
  expect(picked).toEqual(['B']);
});

test('cancel drops the pick and clears the timer', () => {
  const { timers, advance, size } = fakeTimers();
  const delayed = new DelayedPick(timers);
  let picks = 0;
  delayed.start(cardA, () => picks++);
  delayed.cancel();
  expect(delayed.pending).toBe(false);
  expect(size()).toBe(0);
  advance(TAP_PICK_DELAY_MS * 2);
  expect(picks).toBe(0);
  // Cancelling with nothing waiting is harmless.
  delayed.cancel();
  delayed.cancel(cardA);
});

test('it can start again after it fired or was cancelled', () => {
  const { timers, advance } = fakeTimers();
  const delayed = new DelayedPick(timers);
  let picks = 0;
  delayed.start(cardA, () => picks++);
  advance(TAP_PICK_DELAY_MS);
  expect(delayed.start(cardA, () => picks++)).toBe(true);
  delayed.cancel(cardA);
  expect(delayed.start(cardA, () => picks++)).toBe(true);
  advance(TAP_PICK_DELAY_MS);
  expect(picks).toBe(2);
});
