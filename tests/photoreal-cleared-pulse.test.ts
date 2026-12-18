import { expect, test } from 'bun:test';
import type { Field } from '../src/game/core/types';
import {
  BREATHE_PERIOD,
  ClearedPulse,
  PULSE_ARENAS,
  SHIMMER_FRAMES,
  STEADY_LEVEL,
  pulseKind,
} from '../src/game/render/photoreal/cleared-pulse';

const field = () => ({}) as Field;

/** Sees a field uncleared at frame 0, then cleared at frame 100. */
function cleared(pulse: ClearedPulse, f: Field, visited: number) {
  pulse.update(f, false, visited, 0);
  pulse.update(f, false, visited, 99);
  pulse.update(f, true, visited, 100);
}

test('pulseKind: the first three arenas breathe, later ones shimmer, the start field does not breathe', () => {
  expect(PULSE_ARENAS).toBe(3);
  expect([1, 2, 3].map(pulseKind)).toEqual(['breathe', 'breathe', 'breathe']);
  expect([4, 5, 40].map(pulseKind)).toEqual(['shimmer', 'shimmer', 'shimmer']);
  expect(pulseKind(0)).toBe('shimmer');
});

test('a field already cleared on first sight (the start field) never pulses', () => {
  const pulse = new ClearedPulse();
  const start = field();
  pulse.update(start, true, 0, 10);
  for (const frame of [10, 40, 200]) {
    expect(pulse.level(start, frame, false)).toEqual({ breathe: 0, shimmer: 0 });
    pulse.update(start, true, 0, frame);
  }
});

test('arenas 1, 2 and 3 breathe from the moment they are cleared until the player leaves', () => {
  for (const visited of [1, 2, 3]) {
    const pulse = new ClearedPulse();
    const f = field();
    cleared(pulse, f, visited);
    expect(pulse.level(f, 99, false)).toEqual({ breathe: 0, shimmer: 0 });
    let peak = 0;
    for (let frame = 101; frame < 100 + 4 * BREATHE_PERIOD; frame++) {
      const level = pulse.level(f, frame, false);
      expect(level.shimmer).toBe(0);
      expect(level.breathe).toBeGreaterThan(0);
      expect(level.breathe).toBeLessThanOrEqual(1);
      peak = Math.max(peak, level.breathe);
    }
    expect(peak).toBeGreaterThan(0.95);
    // It eases in: the first frame is not at full strength.
    expect(pulse.level(f, 101, false).breathe).toBeLessThan(0.1);
  }
});

test('arena 4 and later give one shimmer that ends', () => {
  const pulse = new ClearedPulse();
  const f = field();
  cleared(pulse, f, 4);
  let last = 0;
  for (let frame = 101; frame < 100 + SHIMMER_FRAMES; frame++) {
    const level = pulse.level(f, frame, false);
    expect(level.breathe).toBe(0);
    expect(level.shimmer).toBeGreaterThan(last);
    expect(level.shimmer).toBeLessThanOrEqual(1);
    last = level.shimmer;
  }
  expect(pulse.level(f, 100 + SHIMMER_FRAMES, false)).toEqual({ breathe: 0, shimmer: 0 });
  expect(pulse.level(f, 100 + 5 * SHIMMER_FRAMES, false)).toEqual({ breathe: 0, shimmer: 0 });
});

test('leaving the field stops the pulse, and a revisit of the cleared field is quiet', () => {
  const pulse = new ClearedPulse();
  const a = field(),
    b = field();
  cleared(pulse, a, 1);
  expect(pulse.level(a, 130, false).breathe).toBeGreaterThan(0);
  pulse.update(b, false, 2, 200);
  expect(pulse.level(a, 210, false)).toEqual({ breathe: 0, shimmer: 0 });
  pulse.update(a, true, 3, 400);
  expect(pulse.level(a, 410, false)).toEqual({ breathe: 0, shimmer: 0 });
});

test('reduced motion gives a steady value instead of the animation', () => {
  const pulse = new ClearedPulse();
  const f = field();
  cleared(pulse, f, 2);
  const values = [101, 130, 145, 400].map((frame) => pulse.level(f, frame, true));
  for (const value of values) expect(value).toEqual({ breathe: STEADY_LEVEL, shimmer: 0 });
});
