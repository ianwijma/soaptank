import { expect, test } from 'bun:test';
import { gunzipSync } from 'node:zlib';
import { readAttachments } from '../server/src/feedback-attachments';
import {
  FEEDBACK_FILES_LIMIT_MS,
  FEEDBACK_PART_LIMIT_MS,
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  type ScreenshotTry,
} from '../src/game/core/feedback-form';
import {
  settledFiles,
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
  const blob = (await fitScreenshot(1200, 1000, encode)) as Blob;
  expect(blob.type).toBe('image/webp');
  expect(seen).toHaveLength(1);
  expect(seen[0].attempt).toMatchObject({ width: 1200, height: 1000 });
});

test('over the cap: lower quality, then smaller, until it fits', async () => {
  // Fits only once the picture has at most 400,000 pixels at the lower quality.
  const { encode, seen } = fakeEncoder(({ width, height, quality }) =>
    width * height <= 400_000 && quality < 0.7 ? FEEDBACK_SCREENSHOT_MAX_BYTES : 300_000,
  );
  const blob = (await fitScreenshot(1200, 1000, encode)) as Blob;
  expect(blob.size).toBe(FEEDBACK_SCREENSHOT_MAX_BYTES);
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
  const blob = (await fitScreenshot(800, 600, encode)) as Blob;
  expect(blob.type).toBe('image/jpeg');
  expect(seen.map(({ type }) => type)).toEqual(['image/webp', 'image/jpeg']);
  expect(FEEDBACK_FILE_NAMES.screenshot(blob)).toBe('screenshot.jpg');
  expect(FEEDBACK_FILE_NAMES.screenshot(new Blob([], { type: 'image/webp' }))).toBe(
    'screenshot.webp',
  );
});

test('no screenshot when nothing fits (too large), or the browser gives no picture or an empty one (cannot encode)', async () => {
  expect(await fitScreenshot(100, 100, fakeEncoder(() => 300_000).encode)).toBe('too-large');
  expect(await fitScreenshot(100, 100, async () => null)).toBe('cannot-encode');
  expect(await fitScreenshot(100, 100, fakeEncoder(() => 0).encode)).toBe('cannot-encode');
  // Neither WebP nor JPEG: never sent.
  const png = fakeEncoder(
    () => 10,
    () => 'image/png',
  );
  expect(await fitScreenshot(100, 100, png.encode)).toBe('cannot-encode');
});

test('no picture at the first size: JPEG is tried there, then the next size, WebP again', async () => {
  // Too large a canvas for this browser at full size (`toBlob` gives null), fine when smaller.
  const seen: { width: number; type: string }[] = [];
  const encode: PictureEncoder = async (attempt, type) => {
    seen.push({ width: attempt.width, type });
    return attempt.width >= 1200 ? null : new Blob([new Uint8Array(1000)], { type });
  };
  const blob = (await fitScreenshot(1200, 1000, encode)) as Blob;
  expect(blob.type).toBe('image/webp');
  expect(seen).toEqual([
    { width: 1200, type: 'image/webp' },
    { width: 1200, type: 'image/jpeg' },
    { width: 1200, type: 'image/webp' },
    { width: 1200, type: 'image/jpeg' },
    { width: 840, type: 'image/webp' },
  ]);
  // No picture at any size, with no error: cannot encode, after every size was tried.
  let calls = 0;
  expect(
    await fitScreenshot(100, 100, async () => {
      calls++;
      return null;
    }),
  ).toBe('cannot-encode');
  expect(calls).toBeGreaterThan(2);
});

test('a tainted canvas (SecurityError) is left out as failed, at once; other throws try on', async () => {
  let calls = 0;
  const tainted: PictureEncoder = async () => {
    calls++;
    throw new DOMException('The canvas has been tainted.', 'SecurityError');
  };
  expect(await fitScreenshot(1200, 1000, tainted)).toBe('failed');
  expect(calls).toBe(1);
  // Another throw at the full size only: a smaller size still makes the picture.
  const once: PictureEncoder = async (attempt, type) => {
    if (attempt.width >= 1200) throw new RangeError('out of memory');
    return new Blob([new Uint8Array(1000)], { type });
  };
  expect(((await fitScreenshot(1200, 1000, once)) as Blob).type).toBe('image/webp');
  // It throws at every size: failed, not cannot-encode.
  expect(
    await fitScreenshot(100, 100, async () => {
      throw new RangeError('out of memory');
    }),
  ).toBe('failed');
});

test('a save is gzipped JSON, read back as it was', async () => {
  const text = JSON.stringify({ name: 'Player', tanks: Array.from({ length: 50 }, (_, i) => i) });
  const blob = await gzipSave(text);
  expect(blob).toBeInstanceOf(Blob);
  const bytes = new Uint8Array(await (blob as Blob).arrayBuffer());
  expect([...bytes.subarray(0, 3)]).toEqual([0x1f, 0x8b, 0x08]);
  expect(gunzipSync(bytes).toString('utf8')).toBe(text);
});

test('the backend takes the saves as the game makes them', async () => {
  const form = new FormData();
  const profile = (await gzipSave(JSON.stringify({ version: 9, name: 'P', tanks: [] }))) as Blob;
  const run = (await gzipSave(
    JSON.stringify({ profileId: 'p', checkpoint: { frame: 1 } }),
  )) as Blob;
  form.set('profile', profile, FEEDBACK_FILE_NAMES.profile(profile));
  form.set('run', run, FEEDBACK_FILE_NAMES.run(run));
  const checked = await readAttachments(form);
  expect(Array.isArray(checked) && checked.map((file) => file.name)).toEqual([
    'profile.json.gz',
    'run.json.gz',
  ]);
});

test('a save over a cap, zipped or unzipped, is left out as too large', async () => {
  // Unzipped: over 10 times the zipped cap.
  expect(await gzipSave('x'.repeat(101), 1000, 100)).toBe('too-large');
  expect(await gzipSave('x'.repeat(100), 1000, 100)).toBeInstanceOf(Blob);
  // Zipped: random text does not shrink.
  const noise = Array.from({ length: 4000 }, () => Math.random().toString(36).slice(2)).join('');
  expect(await gzipSave(noise, 1000, noise.length * 2)).toBe('too-large');
});

test('a browser that cannot zip leaves the save out as cannot-zip; a failing zip as failed', async () => {
  const real = globalThis.CompressionStream;
  try {
    delete (globalThis as { CompressionStream?: unknown }).CompressionStream;
    expect(await gzipSave('{}')).toBe('cannot-zip');
    (globalThis as { CompressionStream?: unknown }).CompressionStream = class {
      constructor() {
        throw new TypeError('no gzip here');
      }
    };
    expect(await gzipSave('{}')).toBe('failed');
  } finally {
    globalThis.CompressionStream = real;
  }
});

const NO_PICTURE = { leftOut: 'none' } as const;

test('the files: each made on its own, a missing one is left out with why (decision 130)', async () => {
  const set = await collectFeedbackFiles({
    picture: NO_PICTURE,
    profile: { text: '{"name":"P"}' },
    run: Promise.resolve({ leftOut: 'none' }),
  });
  expect(Object.keys(set.files)).toEqual(['profile']);
  expect(filesSent(set.files)).toEqual({ screenshot: false, profile: true, run: false });
  expect(set.leftOut).toEqual([
    { file: 'screenshot', reason: 'none' },
    { file: 'run', reason: 'none' },
  ]);

  const withRun = await collectFeedbackFiles({
    picture: { leftOut: 'failed' },
    profile: { text: 'x'.repeat(5_200_000) },
    run: { text: '{"profileId":"a","checkpoint":{}}' },
  });
  expect(Object.keys(withRun.files)).toEqual(['run']);
  expect(FEEDBACK_FILE_NAMES.run(withRun.files.run!)).toBe('run.json.gz');
  expect(withRun.leftOut).toEqual([
    { file: 'screenshot', reason: 'failed' },
    { file: 'profile', reason: 'too-large' },
  ]);

  // The run store's own answers, and a read that throws.
  for (const reason of ['unreadable', 'failed'] as const) {
    const unread = await collectFeedbackFiles({
      picture: NO_PICTURE,
      profile: { text: '{}' },
      run: Promise.resolve({ leftOut: reason }),
    });
    expect(unread.leftOut.at(-1)).toEqual({ file: 'run', reason });
  }
  const failing = await collectFeedbackFiles({
    picture: NO_PICTURE,
    profile: { text: '{}' },
    run: Promise.reject(new Error('blocked')),
  });
  expect(Object.keys(failing.files)).toEqual(['profile']);
  expect(failing.leftOut).toEqual([
    { file: 'screenshot', reason: 'none' },
    { file: 'run', reason: 'failed' },
  ]);

  // Both saves sent: only the picture is listed.
  const all = await collectFeedbackFiles({
    picture: NO_PICTURE,
    profile: { text: '{}' },
    run: { text: '{}' },
  });
  expect(all.leftOut).toEqual([{ file: 'screenshot', reason: 'none' }]);
});

test('a part that hangs is left out at its limit, and what comes later is not taken', async () => {
  let arrive: (save: { text: string }) => void = () => {};
  const run = new Promise<{ text: string }>((resolve) => (arrive = resolve));
  const set = await collectFeedbackFiles({
    picture: NO_PICTURE,
    profile: { text: '{}' },
    run,
    limit: 50,
  });
  arrive({ text: '{}' });
  await Bun.sleep(20);
  expect(Object.keys(set.files)).toEqual(['profile']);
  expect(set.leftOut).toEqual([
    { file: 'screenshot', reason: 'none' },
    { file: 'run', reason: 'timed-out' },
  ]);
});

test('a set of files that never settles, or rejects, is every part left out', async () => {
  const every = (reason: string) => ({
    files: {},
    leftOut: ['screenshot', 'profile', 'run'].map((file) => ({ file, reason })),
  });
  expect(await settledFiles(new Promise(() => {}), 20)).toEqual(every('timed-out') as never);
  expect(await settledFiles(Promise.reject(new Error('no')), 20)).toEqual(every('failed') as never);
  const made = { files: {}, leftOut: [] };
  expect(await settledFiles(Promise.resolve(made), 20)).toBe(made);
  // Each part has its five seconds, and the whole a little longer.
  expect([FEEDBACK_PART_LIMIT_MS, FEEDBACK_FILES_LIMIT_MS]).toEqual([5000, 6000]);
});
