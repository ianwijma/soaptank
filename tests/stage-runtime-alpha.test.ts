import { describe, expect, test } from 'bun:test';
import { StageRuntime } from '../src/game/services/stage-runtime';

const STEP = 20;

describe('stage blend factor', () => {
  test('alpha is the leftover time over the step duration', () => {
    const stage = new StageRuntime();
    const seen: number[] = [];
    let steps = 0;
    stage.subscribe({ step: () => steps++, draw: (alpha) => seen.push(alpha) });
    stage.advance(5);
    stage.advance(10);
    stage.advance(8);
    stage.advance(45);
    expect(steps).toBe(3);
    expect(seen[0]).toBeCloseTo(0.25, 6);
    expect(seen[1]).toBeCloseTo(0.75, 6);
    expect(seen[2]).toBeCloseTo(0.15, 6);
    expect(seen[3]).toBeCloseTo(0.4, 6);
    expect(stage.alpha).toBeCloseTo(0.4, 6);
  });

  test('alpha stays in [0, 1) for any elapsed time', () => {
    const stage = new StageRuntime();
    const seen: number[] = [];
    stage.subscribe({ draw: (alpha) => seen.push(alpha) });
    for (const elapsed of [
      0, 1, 19.999999, 20, 20.00000001, 33.3, 99, 100, 5000, 16.67, 16.67, 16.67,
    ])
      stage.advance(elapsed);
    for (const alpha of seen) {
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThan(1);
    }
  });

  test('alpha is right after the 100 ms catch-up cap', () => {
    const stage = new StageRuntime();
    let steps = 0;
    stage.subscribe({ step: () => steps++ });
    stage.advance(5000);
    expect(steps).toBe(100 / STEP);
    expect(stage.alpha).toBeCloseTo(0, 6);
    stage.advance(107);
    expect(steps).toBe(2 * (100 / STEP));
    expect(stage.alpha).toBeCloseTo(0, 6);
    stage.advance(130);
    expect(stage.alpha).toBeCloseTo(0, 6);
    stage.advance(10);
    expect(stage.alpha).toBeCloseTo(0.5, 6);
  });

  test('while nothing steps (no elapsed time) alpha keeps its last value', () => {
    const stage = new StageRuntime();
    const seen: number[] = [];
    stage.subscribe({ draw: (alpha) => seen.push(alpha) });
    stage.advance(0);
    stage.advance(13);
    stage.advance(0);
    stage.advance(0);
    expect(seen[0]).toBe(0);
    expect(seen[1]).toBeCloseTo(0.65, 6);
    expect(seen[2]).toBe(seen[1]);
    expect(seen[3]).toBe(seen[1]);
  });

  test('skipping the draw still steps and ages everything, and draws nothing', () => {
    const stage = new StageRuntime();
    let steps = 0,
      elapsed = 0,
      drawn = 0;
    stage.subscribe({ step: () => steps++, elapsed: (ms) => (elapsed += ms), draw: () => drawn++ });
    stage.advance(40, false);
    expect(steps).toBe(2);
    expect(elapsed).toBe(40);
    expect(drawn).toBe(0);
    stage.advance(10);
    expect(drawn).toBe(1);
  });

  test('a draw callback that ignores alpha keeps working', () => {
    const stage = new StageRuntime();
    let drawn = 0;
    stage.subscribe({ draw: () => drawn++ });
    stage.advance(20);
    expect(drawn).toBe(1);
  });
});

test('a held run: the background neither advances nor repaints, flashes still run out', () => {
  const stage = new StageRuntime();
  const counts = { advances: 0, paints: 0, draws: 0, ticks: 0 };
  let held = false;
  stage.held = () => held;
  stage.background.advance = () => void counts.advances++;
  stage.effects.tick = () => void counts.ticks++;
  stage.subscribe({ backdrop: () => counts.paints++, draw: () => counts.draws++ });
  const run = () => stage.advance(STEP);
  run();
  expect(counts).toEqual({ advances: 1, paints: 1, draws: 1, ticks: 1 });
  held = true;
  run();
  run();
  expect(counts).toEqual({ advances: 1, paints: 1, draws: 3, ticks: 3 });
  // It goes on from where it stood.
  held = false;
  run();
  expect(counts).toEqual({ advances: 2, paints: 2, draws: 4, ticks: 4 });
});
