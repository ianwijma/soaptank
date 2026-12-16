import { expect, test } from 'bun:test';
import { gunzipSync } from 'node:zlib';
import { readAttachments } from '../server/src/feedback-attachments';
import { FEEDBACK_SCREENSHOT_MAX_BYTES, type ScreenshotTry } from '../src/game/core/feedback-form';
import type { FeedbackDiagnostics } from '../src/game/core/feedback-diagnostics';
import {
  collectFeedbackFiles,
  diagnosticsFile,
  FEEDBACK_FILE_NAMES,
  filesSent,
  fitScreenshot,
  gzipSave,
  savedRunFrames,
  type PictureEncoder,
} from '../src/game/services/feedback-files';
import type { RunSave } from '../src/game/services/run-saves';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { World, emptyInput } from '../src/game/simulation/world';

test('savedRunFrames reads the frames from the stored run save, a wrapper with the checkpoint', () => {
  const world = new World([], [], 5);
  for (let i = 0; i < 12; i++) world.step(emptyInput());
  const captured = captureCheckpoint(world);
  if (!captured.safe) throw new Error(`Not safe to capture: ${captured.reason}`);
  const save: RunSave = { profileId: 'p1', checkpoint: captured.checkpoint };
  expect(captured.checkpoint.stats.frames).toBe(12);
  // What readRunSave hands over: the stored record, as text.
  expect(savedRunFrames(JSON.stringify(save))).toBe(12);
  // A bare checkpoint is not the stored shape.
  expect(savedRunFrames(JSON.stringify(captured.checkpoint))).toBeNull();
});

test('savedRunFrames: malformed or absent answers are null', () => {
  for (const text of [
    '',
    'not json',
    'null',
    '[]',
    '{}',
    '{"profileId":"p"}',
    '{"checkpoint":null}',
    '{"checkpoint":{}}',
    '{"checkpoint":{"stats":{}}}',
    '{"checkpoint":{"stats":{"frames":"12"}}}',
    '{"checkpoint":{"stats":{"frames":null}}}',
  ])
    expect(savedRunFrames(text)).toBeNull();
});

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

function minimalDiagnostics(): FeedbackDiagnostics {
  return {
    format: 1,
    capturedAt: '2026-12-17T10:00:00.000Z',
    frame: null,
    live: null,
    enemies: [],
    allies: [],
    upgradePool: [],
    library: { own: [], subscribed: [], roster: [] },
    upgrades: [],
    events: [],
    performance: { frameMs: [] },
    storage: {
      local: [],
      session: [],
      otherKeys: 0,
      otherBytes: 0,
      caches: [],
      otherCaches: 0,
      indexedDb: [],
      otherDatabases: 0,
    },
    sync: [],
    renderer: {},
  };
}

test('the files: each made on its own, a missing one is left out with why (decision 130)', async () => {
  const set = await collectFeedbackFiles({
    picture: NO_PICTURE,
    profile: { text: '{"name":"P"}' },
    run: Promise.resolve({ leftOut: 'none' }),
  });
  expect(Object.keys(set.files)).toEqual(['profile']);
  expect(filesSent(set.files)).toEqual({
    screenshot: false,
    profile: true,
    run: false,
    diagnostics: false,
  });
  expect(set.leftOut).toEqual([
    { file: 'screenshot', reason: 'none' },
    { file: 'run', reason: 'none' },
    { file: 'diagnostics', reason: 'none' },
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
    { file: 'diagnostics', reason: 'none' },
  ]);

  // The run store's own answers, and a read that throws.
  for (const reason of ['unreadable', 'failed'] as const) {
    const unread = await collectFeedbackFiles({
      picture: NO_PICTURE,
      profile: { text: '{}' },
      run: Promise.resolve({ leftOut: reason }),
    });
    expect(unread.leftOut).toEqual([
      { file: 'screenshot', reason: 'none' },
      { file: 'run', reason },
      { file: 'diagnostics', reason: 'none' },
    ]);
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
    { file: 'diagnostics', reason: 'none' },
  ]);

  // Both saves and the diagnostics sent: only the picture is listed.
  const all = await collectFeedbackFiles({
    picture: NO_PICTURE,
    profile: { text: '{}' },
    run: { text: '{}' },
    diagnostics: { diagnostics: minimalDiagnostics() },
  });
  expect(all.leftOut).toEqual([{ file: 'screenshot', reason: 'none' }]);
  expect(FEEDBACK_FILE_NAMES.diagnostics(all.files.diagnostics!)).toBe('diagnostics.json.gz');
  expect(filesSent(all.files).diagnostics).toBe(true);
  // The backend's own checks take it by its bytes.
  const form = new FormData();
  form.set('diagnostics', all.files.diagnostics!, 'diagnostics.json.gz');
  const checked = await readAttachments(form);
  expect(Array.isArray(checked) && checked.map((file) => file.name)).toEqual([
    'diagnostics.json.gz',
  ]);
  const text = gunzipSync(Buffer.from(await all.files.diagnostics!.arrayBuffer())).toString();
  expect(JSON.parse(text).format).toBe(1);
});

test('the diagnostics: a failing builder is left out as failed, a large one is trimmed, then too-large', async () => {
  const failed = await collectFeedbackFiles({
    picture: NO_PICTURE,
    profile: { text: '{}' },
    run: { text: '{}' },
    diagnostics: Promise.resolve({ leftOut: 'failed' }),
  });
  expect(failed.leftOut).toContainEqual({ file: 'diagnostics', reason: 'failed' });
  const rejected = await collectFeedbackFiles({
    picture: NO_PICTURE,
    profile: { text: '{}' },
    run: { text: '{}' },
    diagnostics: Promise.reject(new Error('boom')),
  });
  expect(rejected.leftOut).toContainEqual({ file: 'diagnostics', reason: 'failed' });

  // Over the unzipped cap until the frame times and the events are dropped.
  const big = minimalDiagnostics();
  big.performance.frameMs = Array.from({ length: 3000 }, () => 16.7);
  big.events = Array.from({ length: 300 }, (_, i) => ({
    t: i,
    kind: 'screen',
    detail: 'x'.repeat(100),
  }));
  const size = JSON.stringify(big).length;
  const trimmed = await diagnosticsFile({ diagnostics: big }, 1_000_000, size - 1);
  expect(trimmed).toBeInstanceOf(Blob);
  const body = JSON.parse(
    gunzipSync(Buffer.from(await (trimmed as Blob).arrayBuffer())).toString(),
  );
  expect(body.trimmed[0]).toBe('performance.frameMs');
  expect(body.performance.frameMs).toEqual([]);
  // Nothing fits: too large.
  expect(await diagnosticsFile({ diagnostics: big }, 1_000_000, 10)).toBe('too-large');
});

/** A promise that never answers: a browser call that stalls. */
const never = <T>() => new Promise<T>(() => {});

test('a run read, a diagnostics source or a picture that never answers is left out as timed-out within the bound', async () => {
  const started = performance.now();
  const set = await collectFeedbackFiles({
    picture: { picture: { width: 100, height: 100 } as HTMLCanvasElement },
    profile: { text: '{}' },
    run: never(),
    diagnostics: never(),
    boundMs: 20,
    screenshotMs: 20,
    diagnosticsMs: 20,
  });
  // The picture's encoder is the real one on a fake canvas: it throws, which is `failed`; the
  // stalled run read and diagnostics source are `timed-out`, and the profile still goes.
  expect(Object.keys(set.files)).toEqual(['profile']);
  expect(set.leftOut.find(({ file }) => file === 'run')).toEqual({
    file: 'run',
    reason: 'timed-out',
  });
  expect(set.leftOut.find(({ file }) => file === 'diagnostics')).toEqual({
    file: 'diagnostics',
    reason: 'timed-out',
  });
  expect(performance.now() - started).toBeLessThan(1000);
});

test('a picture whose encoder never calls back is timed-out, not waited for', async () => {
  const stalled: PictureEncoder = () => never();
  expect(await fitScreenshot(100, 100, stalled, undefined, 20)).toBe('timed-out');
  // The JPEG retry after a PNG answer is bounded too.
  let calls = 0;
  const half: PictureEncoder = async (_attempt, type) =>
    ++calls === 1 ? new Blob([new Uint8Array(5)], { type: 'image/png' }) : never<Blob | null>();
  expect(await fitScreenshot(100, 100, half, undefined, 20)).toBe('timed-out');
  expect(calls).toBe(2);
});

test('all the tries of a slow picture share one deadline', async () => {
  // Every try answers in time, but with a picture over the cap: without one deadline for all of
  // them, the 18 tries (or 36 with the JPEG retry) would each take their 15 ms.
  let calls = 0;
  const slow: PictureEncoder = async (_attempt, type) => {
    calls++;
    await new Promise((resolve) => setTimeout(resolve, 15));
    return new Blob([new Uint8Array(100)], { type });
  };
  const started = performance.now();
  expect(await fitScreenshot(1000, 1000, slow, 10, 50)).toBe('timed-out');
  expect(performance.now() - started).toBeLessThan(120);
  expect(calls).toBeLessThan(8);
  // Within the deadline a slow encoder still gets its answer.
  expect(await fitScreenshot(100, 100, slow, 1000, 500)).toBeInstanceOf(Blob);
});

test('the diagnostics file has one deadline for its source and its zips together', async () => {
  const real = globalThis.CompressionStream;
  try {
    (globalThis as { CompressionStream?: unknown }).CompressionStream = class {
      readable = new ReadableStream({ start() {} });
      writable = new WritableStream();
    };
    // The source takes 60 ms and the zip never answers: the whole is 100 ms, not 60 + 100.
    const source = new Promise<{ diagnostics: FeedbackDiagnostics }>((resolve) =>
      setTimeout(() => resolve({ diagnostics: minimalDiagnostics() }), 60),
    );
    const started = performance.now();
    expect(await diagnosticsFile(source, undefined, undefined, 100)).toBe('timed-out');
    expect(performance.now() - started).toBeLessThan(150);
    // A source that never answers is bound by the same deadline.
    const stalled = performance.now();
    expect(await diagnosticsFile(never(), undefined, undefined, 40)).toBe('timed-out');
    expect(performance.now() - stalled).toBeLessThan(100);
  } finally {
    globalThis.CompressionStream = real;
  }
});

test('a zip that never answers is timed-out, for a save and for the diagnostics file', async () => {
  const real = globalThis.CompressionStream;
  try {
    // A stream that takes the data and never gives it back.
    (globalThis as { CompressionStream?: unknown }).CompressionStream = class {
      readable = new ReadableStream({ start() {} });
      writable = new WritableStream();
    };
    expect(await gzipSave('{}', undefined, undefined, 20)).toBe('timed-out');
    expect(
      await diagnosticsFile({ diagnostics: minimalDiagnostics() }, undefined, undefined, 20),
    ).toBe('timed-out');
    const set = await collectFeedbackFiles({
      picture: NO_PICTURE,
      profile: { text: '{}' },
      run: { text: '{}' },
      diagnostics: { diagnostics: minimalDiagnostics() },
      boundMs: 20,
      diagnosticsMs: 20,
    });
    expect(set.leftOut.map(({ reason }) => reason)).toEqual([
      'none',
      'timed-out',
      'timed-out',
      'timed-out',
    ]);
  } finally {
    globalThis.CompressionStream = real;
  }
});
