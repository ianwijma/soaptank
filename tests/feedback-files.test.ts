import { expect, test } from 'bun:test';
import { gunzipSync } from 'node:zlib';
import { readAttachments } from '../server/src/feedback-attachments';
import { FEEDBACK_SCREENSHOT_MAX_BYTES, type ScreenshotTry } from '../src/game/core/feedback-form';
import {
  collectFeedbackFiles,
  FEEDBACK_FILE_NAMES,
  filesSent,
  fitScreenshot,
  gzipSave,
  type PictureEncoder,
} from '../src/game/services/feedback-files';

/** An encoder that answers each try with a blob of `size(try)` bytes, of `answer(type)` type. */
function fakeEncoder(
  size: (attempt: ScreenshotTry) => number,
  answer: (type: string) => string = (type) => type,
) {
  const seen: { attempt: ScreenshotTry; type: string }[] = [];
  const encode: PictureEncoder = async (attempt, type) => {
    seen.push({ attempt, type });
    return new Blob([new Uint8Array(size(attempt))], { type: answer(type) });
  };
  return { encode, seen };
}

test('a screenshot that fits at once is WebP at full size and the first quality', async () => {
  const { encode, seen } = fakeEncoder(() => 1000);
  const blob = await fitScreenshot(1200, 1000, encode);
  expect(blob?.type).toBe('image/webp');
  expect(seen).toHaveLength(1);
  expect(seen[0].attempt).toMatchObject({ width: 1200, height: 1000 });
});

test('over the cap: lower quality, then smaller, until it fits', async () => {
  // Fits only once the picture has at most 400,000 pixels at the lower quality.
  const { encode, seen } = fakeEncoder(({ width, height, quality }) =>
    width * height <= 400_000 && quality < 0.7 ? FEEDBACK_SCREENSHOT_MAX_BYTES : 300_000,
  );
  const blob = await fitScreenshot(1200, 1000, encode);
  expect(blob?.size).toBe(FEEDBACK_SCREENSHOT_MAX_BYTES);
  const last = seen.at(-1)!.attempt;
  expect(last.width * last.height).toBeLessThanOrEqual(400_000);
  expect(last.quality).toBeLessThan(0.7);
  expect(seen.every(({ type }) => type === 'image/webp')).toBe(true);
});

test('a browser that cannot encode WebP (it answers PNG) gets JPEG from then on', async () => {
  const { encode, seen } = fakeEncoder(
    () => 5000,
    (type) => (type === 'image/webp' ? 'image/png' : type),
  );
  const blob = await fitScreenshot(800, 600, encode);
  expect(blob?.type).toBe('image/jpeg');
  expect(seen.map(({ type }) => type)).toEqual(['image/webp', 'image/jpeg']);
  expect(FEEDBACK_FILE_NAMES.screenshot(blob!)).toBe('screenshot.jpg');
  expect(FEEDBACK_FILE_NAMES.screenshot(new Blob([], { type: 'image/webp' }))).toBe(
    'screenshot.webp',
  );
});

test('no screenshot when nothing fits, the browser gives no picture, or an empty one', async () => {
  expect(await fitScreenshot(100, 100, fakeEncoder(() => 300_000).encode)).toBeNull();
  expect(await fitScreenshot(100, 100, async () => null)).toBeNull();
  expect(await fitScreenshot(100, 100, fakeEncoder(() => 0).encode)).toBeNull();
  // Neither WebP nor JPEG: never sent.
  const png = fakeEncoder(
    () => 10,
    () => 'image/png',
  );
  expect(await fitScreenshot(100, 100, png.encode)).toBeNull();
});

test('a save is gzipped JSON, read back as it was', async () => {
  const text = JSON.stringify({ name: 'Player', tanks: Array.from({ length: 50 }, (_, i) => i) });
  const blob = await gzipSave(text);
  expect(blob).not.toBeNull();
  const bytes = new Uint8Array(await blob!.arrayBuffer());
  expect([...bytes.subarray(0, 3)]).toEqual([0x1f, 0x8b, 0x08]);
  expect(gunzipSync(bytes).toString('utf8')).toBe(text);
});

test('the backend takes the saves as the game makes them', async () => {
  const form = new FormData();
  const profile = await gzipSave(JSON.stringify({ version: 9, name: 'P', tanks: [] }));
  const run = await gzipSave(JSON.stringify({ profileId: 'p', checkpoint: { frame: 1 } }));
  form.set('profile', profile!, FEEDBACK_FILE_NAMES.profile(profile!));
  form.set('run', run!, FEEDBACK_FILE_NAMES.run(run!));
  const checked = await readAttachments(form);
  expect(Array.isArray(checked) && checked.map((file) => file.name)).toEqual([
    'profile.json.gz',
    'run.json.gz',
  ]);
});

test('a save over a cap, zipped or unzipped, is left out', async () => {
  // Unzipped: over 10 times the zipped cap.
  expect(await gzipSave('x'.repeat(101), 1000, 100)).toBeNull();
  expect(await gzipSave('x'.repeat(100), 1000, 100)).not.toBeNull();
  // Zipped: random text does not shrink.
  const noise = Array.from({ length: 4000 }, () => Math.random().toString(36).slice(2)).join('');
  expect(await gzipSave(noise, 1000, noise.length * 2)).toBeNull();
});

test('the files: each made on its own, a missing one is left out', async () => {
  const files = await collectFeedbackFiles({
    picture: null,
    profile: '{"name":"P"}',
    run: Promise.resolve(null),
  });
  expect(Object.keys(files)).toEqual(['profile']);
  expect(filesSent(files)).toEqual({ screenshot: false, profile: true, run: false });

  const withRun = await collectFeedbackFiles({
    picture: null,
    profile: null,
    run: Promise.resolve('{"profileId":"a","checkpoint":{}}'),
  });
  expect(Object.keys(withRun)).toEqual(['run']);
  expect(FEEDBACK_FILE_NAMES.run(withRun.run!)).toBe('run.json.gz');

  // A run that cannot be read is no run; the rest still goes.
  const failing = await collectFeedbackFiles({
    picture: null,
    profile: '{}',
    run: Promise.reject(new Error('blocked')),
  });
  expect(Object.keys(failing)).toEqual(['profile']);
});
