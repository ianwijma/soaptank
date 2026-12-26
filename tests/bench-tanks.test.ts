import { expect, test } from 'bun:test';
import { mean, median, minimum, parseArgs, percentile, runOrder } from '../tools/bench-tanks';

test('parses the flags and defaults to 10 repeats, 60 warm up and 150 timed frames, 4x', () => {
  expect(parseArgs([])).toEqual({ runs: 10, warmup: 60, frames: 150, throttle: 4 });
  expect(parseArgs(['--runs', '2', '--frames', '5', '--url', 'http://x'])).toEqual({
    runs: 2,
    warmup: 60,
    frames: 5,
    throttle: 4,
    url: 'http://x',
  });
});

test('rejects unknown flags, missing and bad values', () => {
  expect(() => parseArgs(['--nope', '1'])).toThrow('Unknown argument --nope');
  expect(() => parseArgs(['--runs'])).toThrow('--runs needs a value');
  expect(() => parseArgs(['--runs', '0'])).toThrow('positive');
  expect(() => parseArgs(['--frames', '1.5'])).toThrow('whole');
});

test('mean, minimum, median and nearest rank percentile', () => {
  expect(mean([1, 2, 3, 6])).toBe(3);
  expect(mean([])).toBeNaN();
  expect(minimum([4, 2, 9])).toBe(2);
  expect(minimum([])).toBeNaN();
  expect(median([9, 1, 5])).toBe(5);
  expect(median([1, 2, 3, 100, 100])).toBe(3);
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  expect(percentile(values, 95)).toBe(95);
  expect(percentile(values, 100)).toBe(100);
  expect(percentile([5], 95)).toBe(5);
  expect(percentile([], 95)).toBeNaN();
});

test('each repeat runs the tanks, then the control', () => {
  expect(runOrder(2)).toEqual(['tanks', 'control', 'tanks', 'control']);
});
