import { expect, test } from 'bun:test';
import { waitForFirstFrame } from '../src/game/render/photoreal/first-frame';
import {
  DRAW_FAILURE_LIMIT,
  DrawFailures,
  TIMED_OUT,
  withDeadline,
} from '../src/game/render/photoreal/startup-guard';

test('a module fetch that never answers is given up when the time is up', async () => {
  const never = new Promise<string>(() => {});
  expect(await withDeadline(never, 20)).toBe(TIMED_OUT);
});

test('a promise that settles in time gives its value or its error', async () => {
  expect(await withDeadline(Promise.resolve('in'), 1000)).toBe('in');
  await expect(withDeadline(Promise.reject(new Error('no')), 1000)).rejects.toThrow('no');
});

test('the first-frame clock can start earlier than the wait, so imports count in the bound', async () => {
  let draws = 0;
  // 8.5 s since the startup began: the wait has no time left and draws nothing.
  const shown = await waitForFirstFrame({
    check: () => 'wait',
    draw: () => void draws++,
    nextFrame: async () => {},
    now: () => 9000,
    startedAt: 500,
  });
  expect(shown).toBe(false);
  expect(draws).toBe(0);
});

test('the photoreal layer goes after repeated failed draws; a good draw starts the count again', () => {
  const failures = new DrawFailures();
  for (let i = 0; i < DRAW_FAILURE_LIMIT - 1; i++) expect(failures.failed()).toBe(false);
  failures.succeeded();
  for (let i = 0; i < DRAW_FAILURE_LIMIT - 1; i++) expect(failures.failed()).toBe(false);
  expect(failures.failed()).toBe(true);
});
