import { expect, test } from 'bun:test';
import {
  FIRST_FRAME_TIMEOUT_MS,
  firstFrameReadiness,
  waitForFirstFrame,
  type FirstFrameParts,
  type Readiness,
} from '../src/game/render/photoreal/first-frame';

const all: FirstFrameParts = {
  loads: true,
  pictures: 'loaded',
  atlas: 'loaded',
  reefReady: true,
  filmReady: true,
  gunsPending: false,
};

test('the first frame is ready only when every picture, the atlas and the guns are in', () => {
  expect(firstFrameReadiness(all)).toBe('ready');
  expect(firstFrameReadiness({ ...all, pictures: 'loading' })).toBe('wait');
  expect(firstFrameReadiness({ ...all, reefReady: false })).toBe('wait');
  expect(firstFrameReadiness({ ...all, filmReady: false })).toBe('wait');
  expect(firstFrameReadiness({ ...all, atlas: 'loading' })).toBe('wait');
  expect(firstFrameReadiness({ ...all, gunsPending: true })).toBe('wait');
});

test('failed pictures end the wait at once; no WebGL2 has nothing to wait for', () => {
  expect(firstFrameReadiness({ ...all, pictures: 'failed', gunsPending: true })).toBe('failed');
  // A bubble atlas that did not load fails the look (both film routes draw from it).
  expect(firstFrameReadiness({ ...all, atlas: 'failed' })).toBe('failed');
  expect(firstFrameReadiness({ ...all, atlas: 'failed', reefReady: false })).toBe('failed');
  expect(firstFrameReadiness({ ...all, loads: false, pictures: 'loading', reefReady: false })).toBe(
    'ready',
  );
});

function clock() {
  let t = 0;
  return {
    now: () => t,
    nextFrame: async () => {
      t += 100;
    },
  };
}

test('the wait draws the hidden scene each turn until the look is ready', async () => {
  const { now, nextFrame } = clock();
  let draws = 0;
  const shown = await waitForFirstFrame({
    check: () => (draws >= 3 ? 'ready' : 'wait'),
    draw: () => void draws++,
    now,
    nextFrame,
  });
  expect(shown).toBe(true);
  expect(draws).toBe(3);
});

test('a look that is ready at once is shown without any hidden draw', async () => {
  const { now, nextFrame } = clock();
  let draws = 0;
  const shown = await waitForFirstFrame({
    check: () => 'ready',
    draw: () => void draws++,
    now,
    nextFrame,
  });
  expect(shown).toBe(true);
  expect(draws).toBe(0);
});

test('a failure ends the wait with the normal look', async () => {
  const { now, nextFrame } = clock();
  const states: Readiness[] = ['wait', 'wait', 'failed'];
  let turn = 0;
  const shown = await waitForFirstFrame({
    check: () => states[turn++]!,
    draw: () => {},
    now,
    nextFrame,
  });
  expect(shown).toBe(false);
  expect(turn).toBe(3);
});

test('the wait gives up after the timeout (8 s) and shows the normal look', async () => {
  expect(FIRST_FRAME_TIMEOUT_MS).toBe(8000);
  const { now, nextFrame } = clock();
  let draws = 0;
  const shown = await waitForFirstFrame({
    check: () => 'wait',
    draw: () => void draws++,
    now,
    nextFrame,
  });
  expect(shown).toBe(false);
  // 100 ms a turn: the 8 s are used up, not more.
  expect(draws).toBe(80);
});

test('a poll that reports ready after the time is up is too late', async () => {
  let t = 7900;
  let polls = 0;
  const shown = await waitForFirstFrame({
    startedAt: 0,
    check: () => (++polls === 1 ? 'wait' : 'ready'),
    draw: () => {},
    now: () => t,
    nextFrame: async () => {
      t = 8100;
    },
  });
  expect(shown).toBe(false);
  expect(polls).toBe(1);
});

test('a destroyed renderer ends the wait', async () => {
  const { now, nextFrame } = clock();
  let draws = 0;
  const shown = await waitForFirstFrame({
    check: () => 'wait',
    draw: () => void draws++,
    now,
    nextFrame,
    cancelled: () => draws >= 2,
  });
  expect(shown).toBe(false);
  expect(draws).toBe(2);
});
