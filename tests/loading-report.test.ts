import { expect, test } from 'bun:test';
import { buildFeedbackDetails } from '../src/game/core/feedback-details';
import {
  FEEDBACK_ERROR_NOTE,
  detailsJson,
  feedbackSentItems,
} from '../src/game/core/feedback-form';
import {
  LOADING_REPORT_CATEGORY,
  LOADING_REPORT_MESSAGE,
  buildLoadingReport,
  loadingGroup,
  loadingReason,
  showsReportButton,
  type LoadingReportBase,
  type LoadingReportFacts,
} from '../src/game/core/loading-report';
import { TAKING_LONG_MS, loadingView, type LoadingInput } from '../src/game/core/loading-state';

// The report of the loading screen (step 3 of "photoreal is the only look", section 3; decisions
// 279 and 280): when its button shows, and what a report holds.

const input = (extra: Partial<LoadingInput> = {}): LoadingInput => ({
  phase: 'files',
  elapsedMs: 0,
  online: true,
  failedRounds: 0,
  looked: true,
  retried: false,
  ...extra,
});

test('the report button shows when loading takes long, not before', () => {
  for (const phase of ['checking', 'files', 'artwork'] as const) {
    expect(showsReportButton(loadingView(input({ phase, elapsedMs: TAKING_LONG_MS - 1 })))).toBe(
      false,
    );
    expect(showsReportButton(loadingView(input({ phase, elapsedMs: TAKING_LONG_MS })))).toBe(true);
  }
});

test('the report button shows without a connection and while files keep failing', () => {
  expect(showsReportButton(loadingView(input({ online: false })))).toBe(true);
  expect(showsReportButton(loadingView(input({ failedRounds: 3 })))).toBe(true);
  // Slow is not broken: the connection that is merely unknown (the storage not looked at) is not.
  expect(showsReportButton(loadingView(input({ online: false, looked: false })))).toBe(false);
});

test('cannot start: first only Try again; after a failed retry Try again and the report', () => {
  const first = loadingView(input({ phase: 'cannot-start', retried: false }));
  expect([first.tryAgain, first.report]).toEqual([true, false]);
  const again = loadingView(input({ phase: 'cannot-start', retried: true }));
  expect([again.tryAgain, again.report]).toEqual([true, true]);
  // However long it has been: the first failure never offers the report.
  expect(
    showsReportButton(
      loadingView(input({ phase: 'cannot-start', elapsedMs: 10 * TAKING_LONG_MS })),
    ),
  ).toBe(false);
});

test('no report button when ready', () => {
  expect(showsReportButton(loadingView(input({ phase: 'ready', elapsedMs: 99999 })))).toBe(false);
});

const facts = (extra: Partial<LoadingReportFacts> = {}): LoadingReportFacts => ({
  state: 'cannot-start-retried',
  loadedBytes: 1234.6,
  totalBytes: 14500000,
  filesDone: 3,
  fileCount: 40,
  failedFiles: [],
  failedRetries: 1,
  elapsedMs: 16400,
  online: true,
  storage: 'memory',
  startError: {
    kind: 'device',
    error: null,
    webgl2: true,
    shader: false,
    shaderLog: 'ERROR: 0:12: syntax',
    renderer: 'ANGLE (Apple, Apple M1, OpenGL 4.1)',
  },
  device: null,
  ...extra,
});

const base = (extra: Partial<LoadingReportBase> = {}): LoadingReportBase => ({
  build: { version: '0.9.0', commit: 'abc1234', release: false },
  address: 'https://soaptank.wijma.cloud/',
  device: { browser: 'Safari', browserVersion: '18', platform: 'iPhone', touch: true },
  screen: { windowWidth: 390, windowHeight: 844, pixelRatio: 3, orientation: 'portrait' },
  settings: { soundVolume: 0.5, efficient: false },
  errors: [{ time: '2026-12-22T10:00:00.000Z', kind: 'console', message: 'boom' }],
  ...extra,
});

test('the report opens as "Loading issue", filed under Bug', () => {
  expect(LOADING_REPORT_MESSAGE).toBe('Loading issue');
  expect(LOADING_REPORT_CATEGORY).toBe('bug');
});

test('a report holds the loading group, the graphics chip, the build, the device and the errors', () => {
  const details = buildFeedbackDetails(buildLoadingReport(facts(), base()));
  expect(details).toEqual({
    build: { version: '0.9.0', commit: 'abc1234', release: false },
    page: { address: 'https://soaptank.wijma.cloud/', area: 'start' },
    device: { browser: 'Safari', browserVersion: '18', platform: 'iPhone', touch: true },
    screen: { windowWidth: 390, windowHeight: 844, pixelRatio: 3, orientation: 'portrait' },
    graphics: { renderer: 'ANGLE (Apple, Apple M1, OpenGL 4.1)' },
    settings: { soundVolume: 0.5, efficient: false },
    loading: {
      state: 'cannot-start-retried',
      reason: 'shader-failed',
      bytesLoaded: 1235,
      bytesTotal: 14500000,
      filesDone: 3,
      filesTotal: 40,
      failedFiles: [],
      failedRetries: 1,
      secondsWaited: 16,
      online: true,
      storage: 'memory',
      deviceChecked: true,
      webgl2: true,
      shader: false,
      shaderLog: 'ERROR: 0:12: syntax',
    },
    errors: [{ time: '2026-12-22T10:00:00.000Z', kind: 'console', message: 'boom' }],
  });
});

test('no screenshot, save or run: the report has no such group', () => {
  const details = buildFeedbackDetails(buildLoadingReport(facts(), base()));
  expect(Object.keys(details).sort()).toEqual(
    ['build', 'device', 'errors', 'graphics', 'loading', 'page', 'screen', 'settings'].sort(),
  );
});

test('without a chip name nothing is claimed about one', () => {
  const none = facts({
    startError: { kind: 'device', error: null, webgl2: false, shaderLog: '', renderer: ' ' },
  });
  const details = buildFeedbackDetails(buildLoadingReport(none, base()));
  expect(details.graphics).toBeUndefined();
  expect(details.loading?.webgl2).toBe(false);
  expect(details.loading?.reason).toBe('no-webgl2');
  expect(details.loading).not.toHaveProperty('shaderLog');
  // A slow load before the device check has run: no webgl facts, no chip, and the report says so.
  const early = buildFeedbackDetails(
    buildLoadingReport(facts({ state: 'taking-long', startError: null }), base()),
  );
  expect(early.graphics).toBeUndefined();
  expect(early.loading).not.toHaveProperty('webgl2');
  expect(early.loading?.deviceChecked).toBe(false);
  expect(early.loading?.reason).toBe('taking-long');
  expect(feedbackSentItems(early).find((item) => item.id === 'graphics-chip')?.text).toBe(
    'not checked yet',
  );
});

test('a slow load after a passed device check still reports the WebGL2, shader and chip facts (280)', () => {
  const slow = buildFeedbackDetails(
    buildLoadingReport(
      facts({
        state: 'taking-long',
        startError: null,
        device: {
          webgl2: true,
          shader: true,
          shaderLog: '',
          renderer: 'ANGLE (Apple, Apple M1, OpenGL 4.1)',
        },
      }),
      base(),
    ),
  );
  expect(slow.graphics).toEqual({ renderer: 'ANGLE (Apple, Apple M1, OpenGL 4.1)' });
  expect(slow.loading).toMatchObject({
    reason: 'taking-long',
    deviceChecked: true,
    webgl2: true,
    shader: true,
  });
  expect(slow.loading).not.toHaveProperty('shaderLog');
  expect(slow.loading).not.toHaveProperty('error');
  expect(feedbackSentItems(slow).find((item) => item.id === 'graphics-chip')?.text).toBe(
    'ANGLE (Apple, Apple M1, OpenGL 4.1)',
  );
});

test("an artwork error after a passed check keeps the check's facts beside the error", () => {
  const details = buildFeedbackDetails(
    buildLoadingReport(
      facts({
        startError: {
          kind: 'thrown',
          error: new Error('no artwork'),
          webgl2: false,
          shaderLog: '',
          renderer: '',
        },
        device: { webgl2: true, shader: true, shaderLog: '', renderer: 'GPU X' },
      }),
      base(),
    ),
  );
  expect(details.loading).toMatchObject({ webgl2: true, shader: true, error: 'Error: no artwork' });
  expect(details.graphics).toEqual({ renderer: 'GPU X' });
});

test('the reason says why the report is offered', () => {
  const thrown = { kind: 'thrown', error: 1, webgl2: true, shaderLog: '', renderer: '' } as const;
  expect(loadingReason('cannot-start', thrown)).toBe('start-error');
  expect(loadingReason('cannot-start-retried', null)).toBe('shader-failed');
  expect(loadingReason('no-connection', null)).toBe('no-connection');
  expect(loadingReason('files-failing', null)).toBe('files-failing');
  expect(loadingReason('preparing', null)).toBe('preparing');
});

test('error text goes as it is, cut to length and not cleaned', () => {
  const secret = 'Failed to fetch https://example.test/file?token=abc123 at /home/ian/app.js:1';
  const kept = loadingGroup(
    facts({ startError: { ...facts().startError!, kind: 'thrown', error: new Error(secret) } }),
  );
  expect(kept.error).toBe(`Error: ${secret}`);
  const long = loadingGroup(
    facts({ startError: { ...facts().startError!, kind: 'thrown', error: 'x'.repeat(900) } }),
  );
  expect(long.error).toBe('x'.repeat(500));
  // The details builder cuts again, whatever a caller hands in.
  const details = buildFeedbackDetails({
    build: { version: '1' },
    loading: { error: 'y'.repeat(900) },
  });
  expect(details.loading?.error).toHaveLength(500);
});

test('the shader log and the failed file names are cut', () => {
  const details = buildFeedbackDetails(
    buildLoadingReport(
      facts({
        startError: { ...facts().startError!, shaderLog: 'l'.repeat(900) },
        failedFiles: Array.from({ length: 9 }, (_, n) => `/photoreal/file-${n}.webp`),
      }),
      base(),
    ),
  );
  expect(details.loading?.shaderLog).toHaveLength(500);
  expect(details.loading?.failedFiles).toEqual(
    Array.from({ length: 5 }, (_, n) => `/photoreal/file-${n}.webp`),
  );
});

test('the game adds no login or account details, whatever the caller hands in', () => {
  const dirty = {
    ...base(),
    address: 'https://ian:secret@soaptank.wijma.cloud/play?code=abc&session=1#frag',
    cookie: 'session=abc',
    token: 'xyz',
    account: { id: 7, name: 'Ian', email: 'ian@example.test' },
    device: { browser: 'Safari', email: 'ian@example.test', userId: 7 },
    settings: { soundVolume: 0.5, name: 'Ian' },
  } as unknown as LoadingReportBase;
  const raw = buildLoadingReport(facts(), dirty) as unknown as Record<string, unknown>;
  Object.assign(raw, { cookie: 'session=abc', account: { id: 7 }, email: 'a@b.c' });
  const json = detailsJson(buildFeedbackDetails(raw as never));
  expect(json).not.toMatch(/secret|session|cookie|token|account|email|userId|Ian|code=|frag/);
  expect(JSON.parse(json).page.address).toBe('https://soaptank.wijma.cloud/play');
});

test('the loading group keeps only its listed fields, of the right kind', () => {
  const details = buildFeedbackDetails({
    build: { version: '1' },
    loading: {
      state: 'taking-long',
      bytesLoaded: Number.NaN,
      filesDone: '3',
      online: 'yes',
      storage: 'disk',
      secret: 'hidden',
      failedFiles: ['/a', 7, '/b'],
    } as never,
  });
  expect(details.loading).toEqual({ state: 'taking-long', failedFiles: ['/a', '/b'] });
});

test('the sent list names the error, the chip, the browser and the version, each with its value', () => {
  const details = buildFeedbackDetails(
    buildLoadingReport(
      facts({
        startError: { ...facts().startError!, kind: 'thrown', error: new Error('no artwork') },
        // The check passed before the artwork failed: its facts come from the screen.
        device: {
          webgl2: true,
          shader: true,
          shaderLog: '',
          renderer: 'ANGLE (Apple, Apple M1, OpenGL 4.1)',
        },
      }),
      base(),
    ),
  );
  const items = feedbackSentItems(details);
  const row = (id: string) => items.find((item) => item.id === id);
  expect(row('error')).toEqual({
    id: 'error',
    title: 'Error',
    text: 'Error: no artwork',
    note: FEEDBACK_ERROR_NOTE,
  });
  expect(FEEDBACK_ERROR_NOTE).toBe(
    'Error text is sent as it is. It can hold web addresses or file names.',
  );
  expect(row('graphics-chip')?.text).toBe('ANGLE (Apple, Apple M1, OpenGL 4.1)');
  expect(row('browser')?.text).toBe('Safari 18');
  expect(row('version')?.text).toBe('0.9.0');
  expect(row('details')?.text).toContain('loading');
});

test('the Error row shows the shader log when the device check failed, else the last error caught', () => {
  const row = (details: ReturnType<typeof buildFeedbackDetails>) =>
    feedbackSentItems(details).find((item) => item.id === 'error')?.text;
  expect(row(buildFeedbackDetails(buildLoadingReport(facts(), base())))).toBe(
    'ERROR: 0:12: syntax',
  );
  const slow = facts({ state: 'taking-long', startError: null });
  expect(row(buildFeedbackDetails(buildLoadingReport(slow, base())))).toBe('boom');
  expect(row(buildFeedbackDetails(buildLoadingReport(slow, base({ errors: [] }))))).toBe(
    'none caught',
  );
});

test('an ordinary report lists none of those rows', () => {
  const details = buildFeedbackDetails({ build: { version: '1' } });
  expect(feedbackSentItems(details).map((item) => item.id)).toEqual(['details']);
});
