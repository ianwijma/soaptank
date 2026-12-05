import { describe, expect, test } from 'bun:test';
import { DrawLimiter, MAX_DRAWS_PER_SECOND } from '../src/game/services/draw-limiter';

/** Frame times of a screen at `hz`, with a repeatable jitter of up to `jitter` ms. */
function frames(hz: number, seconds: number, jitter = 0, start = 1000) {
  const period = 1000 / hz;
  const times: number[] = [];
  for (let i = 0; i * period < seconds * 1000; i++) {
    const wobble = jitter * Math.sin(i * 12.9898);
    times.push(start + i * period + wobble);
  }
  return times;
}

function draws(times: number[], limiter = new DrawLimiter()) {
  return times.map((time) => limiter.shouldDraw(time));
}

describe('draw limiter', () => {
  test('the limit is 60 a second', () => {
    expect(MAX_DRAWS_PER_SECOND).toBe(60);
  });

  test('a 60 Hz screen with jitter draws every frame', () => {
    const times = frames(60, 10, 1.5);
    expect(draws(times).every(Boolean)).toBe(true);
    expect(draws([15.9, 33.3, 50, 67.4, 83.3].map((t) => t + 500)).every(Boolean)).toBe(true);
  });

  test('a 120 Hz screen draws every second frame', () => {
    const result = draws(frames(120, 5, 0.5));
    const count = result.filter(Boolean).length;
    expect(Math.abs(count - result.length / 2)).toBeLessThanOrEqual(1);
    for (let i = 1; i < result.length; i++) expect(result[i] && result[i - 1]).toBe(false);
  });

  test.each([144, 240])('a %i Hz screen draws 60 (+-1) times a second', (hz) => {
    const result = draws(frames(hz, 10, 0.3));
    const perSecond = result.filter(Boolean).length / 10;
    expect(Math.abs(perSecond - 60)).toBeLessThanOrEqual(1);
  });

  test('a 30 Hz screen draws every frame', () => {
    expect(draws(frames(30, 5, 2)).every(Boolean)).toBe(true);
  });

  test.each([59.94, 60.01, 60.05, 60.1, 61])('a %d Hz screen draws every frame', (hz) => {
    expect(draws(frames(hz, 60)).every(Boolean)).toBe(true);
  });

  test('a 60 Hz screen with 3 ms of jitter draws every frame', () => {
    expect(draws(frames(60, 60, 3)).every(Boolean)).toBe(true);
  });

  test.each([75, 90, 165])('a %i Hz screen draws 60 (+-1) times a second', (hz) => {
    const result = draws(frames(hz, 10, 0.3));
    const perSecond = result.filter(Boolean).length / 10;
    expect(Math.abs(perSecond - 60)).toBeLessThanOrEqual(1);
  });

  test('a long pause does not cause a burst afterwards', () => {
    for (const hz of [60, 120, 144, 240]) {
      const limiter = new DrawLimiter();
      const before = frames(hz, 1);
      draws(before, limiter);
      const resume = before[before.length - 1] + 5000;
      const after = frames(hz, 1, 0, resume);
      const result = draws(after, limiter);
      // Never two draws closer together than ~one interval (allowing the half-frame early draw).
      let lastDrawn = -Infinity;
      after.forEach((time, i) => {
        if (!result[i]) return;
        expect(time - lastDrawn).toBeGreaterThanOrEqual(1000 / 60 - 1000 / 120 - 0.01);
        lastDrawn = time;
      });
      const count = result.filter(Boolean).length;
      expect(count).toBeLessThanOrEqual(61);
    }
  });
});
