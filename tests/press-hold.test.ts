import { expect, test } from 'bun:test';
import { HOLD_MS, HOLD_SLOP, PressHold } from '../src/game/core/press-hold';

/** A press-and-hold with a clock that is wound by hand, and a log of what the hint was told. */
function setup() {
  let now = 0;
  const timers: { at: number; run: () => void; off: boolean }[] = [];
  const hold = new PressHold((run, ms) => {
    const timer = { at: now + ms, run, off: false };
    timers.push(timer);
    return () => {
      timer.off = true;
    };
  });
  const said: string[] = [];
  const hint = { show: () => said.push('show'), hide: () => said.push('hide') };
  const wait = (ms: number) => {
    now += ms;
    for (const timer of timers)
      if (!timer.off && timer.at <= now) {
        timer.off = true;
        timer.run();
      }
  };
  const at = (x: number, y: number, pointerType = 'touch', pointerId = 1) => ({
    pointerType,
    pointerId,
    clientX: x,
    clientY: y,
  });
  return { hold, hint, said, wait, at };
}

test('a tap acts and shows no hint', () => {
  const { hold, hint, said, wait, at } = setup();
  hold.down(at(10, 10), hint);
  wait(HOLD_MS - 1);
  expect(hold.up(at(10, 10))).toBe(false);
  wait(HOLD_MS);
  expect(said).toEqual([]);
});

test('a hold shows the hint, and lifting hides it without acting', () => {
  const { hold, hint, said, wait, at } = setup();
  hold.down(at(10, 10), hint);
  wait(HOLD_MS);
  expect(said).toEqual(['show']);
  // A finger is never quite still.
  hold.move(at(10 + HOLD_SLOP, 10));
  expect(said).toEqual(['show']);
  expect(hold.up(at(10 + HOLD_SLOP, 10))).toBe(true);
  expect(said).toEqual(['show', 'hide']);
});

test('a finger that moves away cancels the hint and does not act', () => {
  const { hold, hint, said, wait, at } = setup();
  hold.down(at(10, 10), hint);
  hold.move(at(10, 11 + HOLD_SLOP));
  wait(HOLD_MS);
  expect(said).toEqual([]);
  expect(hold.up(at(10, 10))).toBe(true);
  // The same once the hint is up.
  hold.down(at(10, 10), hint);
  wait(HOLD_MS);
  hold.move(at(40, 10));
  expect(said).toEqual(['show', 'hide']);
  expect(hold.up(at(40, 10))).toBe(true);
  expect(said).toEqual(['show', 'hide']);
});

test('a mouse and a pen are unaffected', () => {
  const { hold, hint, said, wait, at } = setup();
  for (const pointer of ['mouse', 'pen']) {
    hold.down(at(10, 10, pointer), hint);
    wait(HOLD_MS * 2);
    expect(hold.up(at(10, 10, pointer))).toBe(false);
  }
  expect(said).toEqual([]);
});

test('a second finger leaves the first press as it is', () => {
  const { hold, hint, said, wait, at } = setup();
  hold.down(at(10, 10), hint);
  hold.down(at(90, 90, 'touch', 2), hint);
  expect(hold.up(at(90, 90, 'touch', 2))).toBe(false);
  wait(HOLD_MS);
  expect(said).toEqual(['show']);
  expect(hold.up(at(10, 10))).toBe(true);
});
