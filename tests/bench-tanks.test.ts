import { expect, test } from 'bun:test';
import {
  mean,
  median,
  parseArgs,
  percentDiff,
  percentile,
  runOrder,
  summarize,
  withinLimit,
} from '../tools/bench-tanks';

test('parses the flags and defaults to 5 runs, 3 s warm up, 10 s, 4x, 110%', () => {
  expect(parseArgs([])).toEqual({ runs: 5, warmup: 3, measure: 10, throttle: 4, limit: 110 });
  expect(parseArgs(['--runs', '2', '--measure', '5', '--url', 'http://x'])).toEqual({
    runs: 2,
    warmup: 3,
    measure: 5,
    throttle: 4,
    limit: 110,
    url: 'http://x',
  });
});

test('rejects unknown flags, missing and bad values', () => {
  expect(() => parseArgs(['--nope', '1'])).toThrow('Unknown argument --nope');
  expect(() => parseArgs(['--runs'])).toThrow('--runs needs a value');
  expect(() => parseArgs(['--runs', '0'])).toThrow('positive');
  expect(() => parseArgs(['--runs', '1.5'])).toThrow('whole');
});

test('mean and nearest rank percentile', () => {
  expect(mean([1, 2, 3, 6])).toBe(3);
  expect(mean([])).toBeNaN();
  expect(median([9, 1, 5])).toBe(5);
  expect(median([1, 2, 3, 100, 100])).toBe(3);
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  expect(percentile(values, 95)).toBe(95);
  expect(percentile(values, 100)).toBe(100);
  expect(percentile([5], 95)).toBe(5);
  expect(percentile([], 95)).toBeNaN();
});

test('summarize reports frames, interval and work stats', () => {
  expect(summarize([10, 20], [1, 3])).toEqual({
    frames: 2,
    intervalMean: 15,
    intervalP95: 20,
    workMean: 2,
    workP95: 3,
  });
});

test('percent difference and the limit', () => {
  expect(percentDiff(110, 100)).toBeCloseTo(10);
  expect(percentDiff(90, 100)).toBeCloseTo(-10);
  expect(withinLimit(110, 100, 110)).toBe(true);
  expect(withinLimit(110.1, 100, 110)).toBe(false);
});

test('looks alternate, classic first', () => {
  expect(runOrder(2)).toEqual(['classic', 'new', 'classic', 'new']);
});
