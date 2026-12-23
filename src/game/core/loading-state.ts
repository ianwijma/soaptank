/*
 * The states of the loading screen (`docs/photoreal-only-spec.md`, section 2; decisions 277 to 279),
 * as one pure table: what the bar does, which buttons show and what the screen says. The screen
 * (`components/loading-screen.tsx`) only draws a `LoadingView`; nothing here knows the browser.
 *
 * Loading has no time limit. Slow is not broken: the only "broken" state is the one the device check
 * ends in, and it never ends by itself.
 */

/** Where the opening attempt is. */
export type LoadingPhase =
  /** The device check: one small WebGL2 context and the film shader. */
  | 'checking'
  /** The photoreal files are coming in. */
  | 'files'
  /** The artwork is being made (the files are all in). */
  | 'artwork'
  /** Everything is in: Play shows. */
  | 'ready'
  /** The device check failed (or the artwork could not be made). */
  | 'cannot-start';

export type LoadingState =
  | 'loading'
  | 'taking-long'
  | 'preparing'
  | 'no-connection'
  | 'files-failing'
  | 'cannot-start'
  | 'cannot-start-retried'
  | 'ready';

export interface LoadingInput {
  phase: LoadingPhase;
  /** Milliseconds since this attempt began. */
  elapsedMs: number;
  /** What the browser says about the connection. */
  online: boolean;
  /**
   * Rounds that failed (`PhotorealProgress.failedRounds`): the failed tries in a row of the file
   * that failed most, not the number of downloads. While the device check's own chunk does not
   * load, its failed tries count the same way.
   */
  failedRounds: number;
  /**
   * Whether "no connection" is known. While the files load: every file that is not in yet was
   * looked for in the storage (`PhotorealProgress.looked`), because an offline start with
   * everything stored is no problem. While the device check loads: its chunk failed to load.
   */
  looked: boolean;
  /** In "cannot start": the attempt ran again after a first failure and failed again. */
  retried: boolean;
}

export interface LoadingView {
  state: LoadingState;
  /** The bar shows and is real (a `<progress>`) rather than standing still. */
  barMoves: boolean;
  /** The bar stands still and is dimmed. */
  dimmed: boolean;
  /** The bar stands still in the warning colour, and is only decoration (hidden from screen readers). */
  warning: boolean;
  /** The filled "Try again" button. */
  tryAgain: boolean;
  /**
   * The outlined "Report a problem" button is allowed in this state. Step 3 draws it; until then the
   * screen shows no button for it.
   */
  report: boolean;
  /** The words of the screen; empty means none. */
  words: string;
}

/** The loading has taken long after this (ms): the report is offered (section 2). */
export const TAKING_LONG_MS = 15000;
/** This many failed rounds while online (decision 278's "3 rounds"): "some files do not load". */
export const FILES_FAILING_AFTER = 3;
/** The share of the bar that the files take; the artwork takes the rest. */
export const FILES_BAR_SHARE = 0.9;

/** Every word of the loading screen, in one place. */
export const LOADING_WORDS = {
  noConnection: 'No connection. Loading goes on when you are back online.',
  filesFailing: 'Some files do not load. Still trying.',
  cannotStart: 'The game cannot start.',
  /** Only spoken (screen readers): the Play button takes the place of the bar. */
  ready: 'Ready. Press Play.',
  tryAgain: 'Try again',
  report: 'Report a problem',
} as const;

const none = { barMoves: false, dimmed: false, warning: false, tryAgain: false, report: false };

export function loadingView(input: LoadingInput): LoadingView {
  if (input.phase === 'cannot-start') {
    return {
      ...none,
      state: input.retried ? 'cannot-start-retried' : 'cannot-start',
      warning: true,
      tryAgain: true,
      report: input.retried,
      words: LOADING_WORDS.cannotStart,
    };
  }
  if (input.phase === 'ready') return { ...none, state: 'ready', words: '' };
  const long = input.elapsedMs >= TAKING_LONG_MS;
  // The device check's chunk is a file too: it can fail to load, and then the screen says so.
  if (input.phase === 'files' || input.phase === 'checking') {
    if (!input.online && input.looked)
      return {
        ...none,
        state: 'no-connection',
        dimmed: true,
        report: true,
        words: LOADING_WORDS.noConnection,
      };
    if (input.online && input.failedRounds >= FILES_FAILING_AFTER)
      return {
        ...none,
        state: 'files-failing',
        dimmed: true,
        report: true,
        words: LOADING_WORDS.filesFailing,
      };
  }
  return {
    ...none,
    state: input.phase === 'artwork' ? 'preparing' : long ? 'taking-long' : 'loading',
    barMoves: true,
    report: long,
    words: '',
  };
}

/**
 * How many rounds the start has been stuck, 0 while it is not: from the moment the screen would say
 * that some files do not load (also without a connection: a newer version can be stored already).
 * "Cannot start" counts while Try again is busy: that press may bring a newer version too.
 */
export function stuckRounds(input: {
  phase: LoadingPhase;
  failedRounds: number;
  retrying: boolean;
}): number {
  if (input.phase === 'cannot-start') return input.retrying ? 1 : 0;
  if (input.phase !== 'files' && input.phase !== 'checking') return 0;
  return input.failedRounds >= FILES_FAILING_AFTER ? input.failedRounds : 0;
}

/** How far the bar is, 0 to 1: the files by their bytes, then the artwork. */
export function loadingFraction(
  phase: LoadingPhase,
  fileFraction: number,
  artworkFraction: number,
): number {
  const clamp = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);
  if (phase === 'ready') return 1;
  if (phase === 'artwork') return FILES_BAR_SHARE + (1 - FILES_BAR_SHARE) * clamp(artworkFraction);
  if (phase === 'files') return FILES_BAR_SHARE * clamp(fileFraction);
  return 0;
}
