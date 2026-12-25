import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { GuardedDraw, type DrawTimers } from '../src/components/guarded-draw';
import { PICTURE_PAUSE_MAX_MS, PICTURE_PAUSE_MS } from '../src/components/photoreal-pictures';

let warn: ReturnType<typeof spyOn>;
beforeEach(() => (warn = spyOn(console, 'warn').mockImplementation(() => {})));
afterEach(() => warn.mockRestore());

function clock() {
  let now = 0;
  let waiting: { at: number; run: () => void } | null = null;
  const timers: DrawTimers = {
    now: () => now,
    set: (run, milliseconds) => (waiting = { at: now + milliseconds, run }),
    clear: (timer) => {
      if (waiting === timer) waiting = null;
    },
  };
  return {
    timers,
    pause: () => (waiting ? waiting.at - now : null),
    fire() {
      const due = waiting!;
      waiting = null;
      now = due.at;
      due.run();
    },
    pass: (milliseconds: number) => void (now += milliseconds),
  };
}

test('a draw that fails for ever is tried after growing pauses, noted once, and heals', () => {
  const time = clock();
  let broken = true,
    draws = 0;
  const guard = new GuardedDraw(
    'a canvas',
    () => {
      draws++;
      if (broken) throw new Error('no');
    },
    () => {
      // The canvas fails here too: nothing comes out of the guard.
      throw new Error('still no');
    },
    time.timers,
  );
  expect(() => guard.run()).not.toThrow();
  const pauses = [time.pause()];
  for (let i = 0; i < 9; i++) {
    time.fire();
    pauses.push(time.pause());
  }
  expect(pauses.slice(0, 3)).toEqual([
    PICTURE_PAUSE_MS,
    PICTURE_PAUSE_MS * 2,
    PICTURE_PAUSE_MS * 4,
  ]);
  expect(pauses.at(-1)).toBe(PICTURE_PAUSE_MAX_MS);
  expect(warn).toHaveBeenCalledTimes(1);
  broken = false;
  time.fire();
  expect(draws).toBe(11);
  expect(time.pause()).toBeNull();
});

test('a change draws at once, a frame of a loop waits for the pause', () => {
  const time = clock();
  let draws = 0;
  const guard = new GuardedDraw(
    'a canvas',
    () => {
      draws++;
      throw new Error('no');
    },
    undefined,
    time.timers,
  );
  guard.frame();
  guard.frame();
  expect(draws).toBe(1);
  time.pass(PICTURE_PAUSE_MS);
  guard.frame();
  expect(draws).toBe(2);
  guard.run();
  expect(draws).toBe(3);
  guard.stop();
  expect(time.pause()).toBeNull();
});
