import { expect, test } from 'bun:test';
import { HOLD_MS, HOLD_SLOP, PressHold } from '../src/game/core/press-hold';

/** A press-and-hold with a clock that is wound by hand, and a log of what the hint was told. */
function setup() {
  let now = 0;
  const timers: { at: number; run: () => void; off: boolean }[] = [];
  const hold = new PressHold<string>((run, ms) => {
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
  hold.down(at(10, 10), 'info', hint);
  wait(HOLD_MS - 1);
  expect(hold.up(at(10, 10))).toBeNull();
  wait(HOLD_MS);
  expect(said).toEqual([]);
});

test('a hold shows the hint, and lifting hides it without acting', () => {
  const { hold, hint, said, wait, at } = setup();
  hold.down(at(10, 10), 'info', hint);
  wait(HOLD_MS);
  expect(said).toEqual(['show']);
  // A finger is never quite still.
  hold.move(at(10 + HOLD_SLOP, 10));
  expect(said).toEqual(['show']);
  expect(hold.up(at(10 + HOLD_SLOP, 10))).toBe('info');
  expect(said).toEqual(['show', 'hide']);
});

test('a quick tap that shakes still acts', () => {
  const { hold, hint, said, wait, at } = setup();
  hold.down(at(10, 10), 'info', hint);
  hold.move(at(10, 11 + HOLD_SLOP));
  wait(HOLD_MS - 1);
  // Nothing to keep from acting: the browser decides what the press was.
  expect(hold.up(at(10, 10))).toBeNull();
  expect(said).toEqual([]);
});

test('a finger that moves away before the hold is over shows no hint', () => {
  const { hold, hint, said, wait, at } = setup();
  hold.down(at(10, 10), 'info', hint);
  hold.move(at(40, 10));
  wait(HOLD_MS);
  // Not even back where it started.
  hold.move(at(10, 10));
  wait(HOLD_MS);
  expect(said).toEqual([]);
});

test('a finger that moves away from a hint hides it and does not act', () => {
  const { hold, hint, said, wait, at } = setup();
  hold.down(at(10, 10), 'info', hint);
  wait(HOLD_MS);
  hold.move(at(40, 10));
  expect(said).toEqual(['show', 'hide']);
  expect(hold.up(at(40, 10))).toBe('info');
  expect(said).toEqual(['show', 'hide']);
});

test('a mouse and a pen are unaffected', () => {
  const { hold, hint, said, wait, at } = setup();
  for (const pointer of ['mouse', 'pen']) {
    hold.down(at(10, 10, pointer), 'info', hint);
    expect(hold.pressed).toBeNull();
    wait(HOLD_MS * 2);
    expect(hold.up(at(10, 10, pointer))).toBeNull();
  }
  expect(said).toEqual([]);
});

test('a second finger changes neither the first press nor the control it holds', () => {
  const { hold, hint, said, wait, at } = setup();
  hold.down(at(10, 10), 'info', hint);
  hold.down(at(90, 90, 'touch', 2), 'play', hint);
  expect(hold.up(at(90, 90, 'touch', 2))).toBeNull();
  wait(HOLD_MS);
  expect(said).toEqual(['show']);
  expect(hold.pressed).toBe('info');
  expect(hold.up(at(10, 10))).toBe('info');
});

test('no control is remembered once the finger lifts', () => {
  const { hold, hint, wait, at } = setup();
  hold.down(at(10, 10), 'info', hint);
  expect(hold.pressed).toBe('info');
  wait(HOLD_MS);
  hold.up(at(10, 10));
  expect(hold.pressed).toBeNull();
});
