import { expect, test } from 'bun:test';
import {
  FILES_BAR_SHARE,
  FILES_FAILING_AFTER,
  LOADING_WORDS,
  TAKING_LONG_MS,
  loadingFraction,
  loadingView,
  stuckRounds,
  type LoadingInput,
  type LoadingPhase,
} from '../src/game/core/loading-state';

// The state table of the loading screen (step 2a of "photoreal is the only look", section 2).

test('the start is stuck once files keep failing, and while Try again is busy', () => {
  for (const phase of ['checking', 'files'] as const) {
    const rounds = (failedRounds: number) => stuckRounds({ phase, failedRounds, retrying: false });
    expect(rounds(FILES_FAILING_AFTER - 1)).toBe(0);
    // It counts on: every round is a new reason to look for a newer version.
    expect(rounds(FILES_FAILING_AFTER)).toBe(FILES_FAILING_AFTER);
    expect(rounds(FILES_FAILING_AFTER + 1)).toBe(FILES_FAILING_AFTER + 1);
  }
  for (const phase of ['artwork', 'ready'] as const)
    expect(stuckRounds({ phase, failedRounds: 9, retrying: true })).toBe(0);
  expect(stuckRounds({ phase: 'cannot-start', failedRounds: 9, retrying: false })).toBe(0);
  expect(stuckRounds({ phase: 'cannot-start', failedRounds: 0, retrying: true })).toBe(1);
});

const input = (extra: Partial<LoadingInput> = {}): LoadingInput => ({
  phase: 'files',
  elapsedMs: 0,
  online: true,
  failedRounds: 0,
  looked: true,
  retried: false,
  ...extra,
});

test('loading: the bar moves, no buttons, no words', () => {
  for (const phase of ['checking', 'files'] as const) {
    expect(loadingView(input({ phase }))).toEqual({
      state: 'loading',
      barMoves: true,
      dimmed: false,
      warning: false,
      tryAgain: false,
      report: false,
      words: '',
    });
  }
});

test('taking long (15 s): the bar still moves and a report is allowed, with no words', () => {
  const before = loadingView(input({ elapsedMs: TAKING_LONG_MS - 1 }));
  expect(before.state).toBe('loading');
  expect(before.report).toBe(false);
  const after = loadingView(input({ elapsedMs: TAKING_LONG_MS }));
  expect(after).toMatchObject({ state: 'taking-long', barMoves: true, report: true, words: '' });
  expect(after.tryAgain).toBe(false);
});

test('preparing the artwork: the bar moves; the report is allowed only after 15 s', () => {
  expect(loadingView(input({ phase: 'artwork' }))).toMatchObject({
    state: 'preparing',
    barMoves: true,
    report: false,
    words: '',
  });
  expect(loadingView(input({ phase: 'artwork', elapsedMs: 60000 }))).toMatchObject({
    state: 'preparing',
    report: true,
  });
});

test('no connection: the bar stands still and is dimmed, the report is allowed', () => {
  expect(loadingView(input({ online: false }))).toEqual({
    state: 'no-connection',
    barMoves: false,
    dimmed: true,
    warning: false,
    tryAgain: false,
    report: true,
    words: LOADING_WORDS.noConnection,
  });
  // No connection wins over failed downloads: they are the same thing then.
  expect(loadingView(input({ online: false, failedRounds: 9 })).state).toBe('no-connection');
});

test('offline, "no connection" waits until the stored files were looked at', () => {
  // An offline start with everything stored is no problem: no words while the storage is read.
  expect(loadingView(input({ online: false, looked: false }))).toMatchObject({
    state: 'loading',
    barMoves: true,
    words: '',
  });
  expect(loadingView(input({ online: false, looked: true })).state).toBe('no-connection');
  // Nor does the failure message come early while offline.
  expect(loadingView(input({ online: false, looked: false, failedRounds: 9 })).state).toBe(
    'loading',
  );
});

test('the device check chunk that does not load: no connection offline, "files do not load" online', () => {
  // `looked` is "its chunk failed once" while the device check is loading.
  expect(loadingView(input({ phase: 'checking', online: false, looked: false })).state).toBe(
    'loading',
  );
  expect(loadingView(input({ phase: 'checking', online: false, looked: true }))).toMatchObject({
    state: 'no-connection',
    words: LOADING_WORDS.noConnection,
  });
  expect(
    loadingView(input({ phase: 'checking', failedRounds: FILES_FAILING_AFTER })),
  ).toMatchObject({ state: 'files-failing', words: LOADING_WORDS.filesFailing, report: true });
  expect(
    loadingView(input({ phase: 'checking', failedRounds: FILES_FAILING_AFTER - 1 })).state,
  ).toBe('loading');
});

test('files keep failing while online (3 rounds): still, dimmed, report allowed', () => {
  expect(loadingView(input({ failedRounds: FILES_FAILING_AFTER - 1 })).state).toBe('loading');
  expect(loadingView(input({ failedRounds: FILES_FAILING_AFTER }))).toEqual({
    state: 'files-failing',
    barMoves: false,
    dimmed: true,
    warning: false,
    tryAgain: false,
    report: true,
    words: LOADING_WORDS.filesFailing,
  });
});

test('failed downloads and a lost connection only count while the files load', () => {
  expect(loadingView(input({ phase: 'artwork', online: false, failedRounds: 5 })).state).toBe(
    'preparing',
  );
});

test('cannot start, first time: the bar stands still in the warning colour, only Try again', () => {
  expect(loadingView(input({ phase: 'cannot-start' }))).toEqual({
    state: 'cannot-start',
    barMoves: false,
    dimmed: false,
    warning: true,
    tryAgain: true,
    report: false,
    words: LOADING_WORDS.cannotStart,
  });
});

test('cannot start after a failed retry: Try again and a report', () => {
  expect(loadingView(input({ phase: 'cannot-start', retried: true }))).toEqual({
    state: 'cannot-start-retried',
    barMoves: false,
    dimmed: false,
    warning: true,
    tryAgain: true,
    report: true,
    words: LOADING_WORDS.cannotStart,
  });
});

test('cannot start never depends on time, connection or failed downloads', () => {
  const first = loadingView(input({ phase: 'cannot-start' }));
  expect(
    loadingView(input({ phase: 'cannot-start', elapsedMs: 1e9, online: false, failedRounds: 50 })),
  ).toEqual(first);
});

test('ready: no bar, no buttons of the loading screen', () => {
  expect(loadingView(input({ phase: 'ready', elapsedMs: 1e9, online: false }))).toEqual({
    state: 'ready',
    barMoves: false,
    dimmed: false,
    warning: false,
    tryAgain: false,
    report: false,
    words: '',
  });
});

test('the words are the table of the spec', () => {
  expect(LOADING_WORDS).toEqual({
    noConnection: 'No connection. Loading goes on when you are back online.',
    filesFailing: 'Some files do not load. Still trying.',
    cannotStart: 'The game cannot start.',
    ready: 'Ready. Press Play.',
    tryAgain: 'Try again',
    report: 'Report a problem',
  });
});

test('the bar: files by their bytes up to their share, then the artwork, never backwards', () => {
  const at = (phase: LoadingPhase, files: number, artwork: number) =>
    loadingFraction(phase, files, artwork);
  expect(at('checking', 0.7, 0.7)).toBe(0);
  expect(at('files', 0, 0)).toBe(0);
  expect(at('files', 0.5, 0)).toBeCloseTo(FILES_BAR_SHARE * 0.5);
  expect(at('files', 1, 0)).toBeCloseTo(FILES_BAR_SHARE);
  expect(at('artwork', 1, 0)).toBeCloseTo(FILES_BAR_SHARE);
  expect(at('artwork', 1, 0.5)).toBeCloseTo(FILES_BAR_SHARE + (1 - FILES_BAR_SHARE) / 2);
  expect(at('artwork', 1, 1)).toBeCloseTo(1);
  expect(at('ready', 0, 0)).toBe(1);
  // Rubbish in is kept inside the bar.
  expect(at('files', 7, 0)).toBeCloseTo(FILES_BAR_SHARE);
  expect(at('files', Number.NaN, 0)).toBe(0);
  expect(at('artwork', 1, -3)).toBeCloseTo(FILES_BAR_SHARE);
});
