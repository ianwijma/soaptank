import { expect, test } from 'bun:test';
import {
  firstFrameReadiness,
  type FirstFrameParts,
} from '../src/game/render/photoreal/first-frame';

const all: FirstFrameParts = {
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

test('failed pictures end the wait at once', () => {
  expect(firstFrameReadiness({ ...all, pictures: 'failed', gunsPending: true })).toBe('failed');
  // A bubble atlas that did not load fails the look (the gun collars come from it).
  expect(firstFrameReadiness({ ...all, atlas: 'failed' })).toBe('failed');
  expect(firstFrameReadiness({ ...all, atlas: 'failed', reefReady: false })).toBe('failed');
});
