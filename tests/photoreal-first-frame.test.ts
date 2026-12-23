import { expect, test } from 'bun:test';
import {
  firstFrameReadiness,
  type FirstFrameParts,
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
