/*
 * The report from the loading screen (`docs/photoreal-only-spec.md`, section 3; decisions 279 and
 * 280): when its button shows, and what the report holds. Pure: the screen hands plain facts in,
 * nothing here touches `window`, storage or the network, so the same builder can serve the crash
 * pop-up later (`buildLoadingReport` is the loading part; the caller adds the browser's part).
 *
 * The report holds the graphics chip name, the kept start error and the shader log, and the last
 * errors the game caught (sent as they are, decision 133). The game adds no login or account
 * details: only the fields `FeedbackDetailsInput` lists can ride along.
 */
import {
  clipErrorMessage,
  errorText,
  FEEDBACK_ERROR_MAX_CHARACTERS,
  type FeedbackError,
} from './feedback-errors';
import {
  FEEDBACK_LOADING_FAILED_FILES,
  type FeedbackBuild,
  type FeedbackDetailsInput,
  type FeedbackDevice,
  type FeedbackLoading,
  type FeedbackScreen,
  type FeedbackSettings,
} from './feedback-details';
import type { FeedbackCategory } from './feedback-form';
import type { LoadingState, LoadingView } from './loading-state';

/** The message the form opens with; the player can change it. */
export const LOADING_REPORT_MESSAGE = 'Loading issue';
export const LOADING_REPORT_CATEGORY: FeedbackCategory = 'bug';

/** Whether the report button shows: the state allows it (`LoadingView.report`). */
export const showsReportButton = (view: Pick<LoadingView, 'report'>): boolean => view.report;

/** Why the last start failed (`services/start-failure.ts`); the report keeps its facts. */
export interface LoadingStartError {
  kind: 'device' | 'thrown';
  error: unknown;
  webgl2: boolean;
  /** Whether the film shader compiled; undefined when no check got that far. */
  shader?: boolean;
  shaderLog: string;
  renderer: string;
}

/** What the screen knew when the player pressed the report button. */
export interface LoadingReportFacts {
  state: LoadingState;
  loadedBytes: number;
  totalBytes: number;
  filesDone: number;
  fileCount: number;
  /** The files that have failed to load, by path; the report keeps the first few. */
  failedFiles: readonly string[];
  /** Times the player ran the attempt again and it failed again. */
  failedRetries: number;
  elapsedMs: number;
  online: boolean;
  /** Where the files are kept: the browser's cache, or only in memory. */
  storage: 'cache' | 'memory';
  /** The kept start error; null when the start has not failed. */
  startError: LoadingStartError | null;
  /**
   * What the device check read (WebGL2, the film shader, the chip), whenever it has run, also when
   * it passed and the load is only slow. Null while it has not run yet (a chunk that does not load).
   */
  device: LoadingDeviceFacts | null;
}

/** The device check's facts (`DeviceCheckFacts` in `services/start-failure.ts`). */
export interface LoadingDeviceFacts {
  webgl2: boolean;
  shader: boolean;
  shaderLog: string;
  renderer: string;
}

/** Why the report is offered, in one word. */
export function loadingReason(state: LoadingState, startError: LoadingStartError | null): string {
  if (state !== 'cannot-start' && state !== 'cannot-start-retried') return state;
  if (startError?.kind === 'thrown') return 'start-error';
  if (startError && !startError.webgl2) return 'no-webgl2';
  return 'shader-failed';
}

/** The `loading` group of a report. Text is cut to length and otherwise left as it is (133). */
export function loadingGroup(facts: LoadingReportFacts): FeedbackLoading {
  const start = facts.startError;
  const group: FeedbackLoading = {
    state: facts.state,
    reason: loadingReason(facts.state, start),
    bytesLoaded: Math.round(facts.loadedBytes),
    bytesTotal: Math.round(facts.totalBytes),
    filesDone: facts.filesDone,
    filesTotal: facts.fileCount,
    failedFiles: facts.failedFiles.slice(0, FEEDBACK_LOADING_FAILED_FILES),
    failedRetries: facts.failedRetries,
    secondsWaited: Math.round(facts.elapsedMs / 1000),
    online: facts.online,
    storage: facts.storage,
  };
  // The device facts whenever the check has run (decision 280): a slow load reports them too.
  const check = deviceFactsOf(facts);
  group.deviceChecked = check !== null;
  if (check) {
    group.webgl2 = check.webgl2;
    group.shader = check.shader;
    if (check.shaderLog) group.shaderLog = clipErrorMessage(check.shaderLog);
  }
  if (start?.kind === 'thrown')
    group.error = clipErrorMessage(errorText(start.error), FEEDBACK_ERROR_MAX_CHARACTERS);
  return group;
}

/**
 * What the device check read: its own facts, else what a device start error kept of them (a check
 * that failed), else nothing (it has not run).
 */
function deviceFactsOf(facts: LoadingReportFacts): LoadingDeviceFacts | null {
  if (facts.device) return facts.device;
  const start = facts.startError;
  if (start?.kind === 'device')
    return {
      webgl2: start.webgl2,
      shader: start.shader ?? false,
      shaderLog: start.shaderLog,
      renderer: start.renderer,
    };
  return null;
}

/** The browser's and the game's part of the details, read by the caller. */
export interface LoadingReportBase {
  build: FeedbackBuild;
  /** The page address; the details builder takes query and login part off. */
  address: string;
  device?: FeedbackDevice;
  screen?: FeedbackScreen;
  settings?: FeedbackSettings;
  /** The last errors the game caught (`capturedErrors()`). */
  errors?: FeedbackError[];
}

/**
 * The details of a loading report, before `buildFeedbackDetails` keeps only the listed fields: the
 * chip name goes under `graphics.renderer` (decision 280). No screenshot, save or run: they are
 * left out and listed as not sent by the dialog (decision 130).
 */
export function buildLoadingReport(
  facts: LoadingReportFacts,
  base: LoadingReportBase,
): FeedbackDetailsInput {
  const renderer = deviceFactsOf(facts)?.renderer.trim();
  return {
    build: base.build,
    page: { address: base.address, area: 'start' },
    device: base.device,
    screen: base.screen,
    settings: base.settings,
    graphics: renderer ? { renderer: clipErrorMessage(renderer, 200) } : undefined,
    loading: loadingGroup(facts),
    errors: base.errors,
  };
}
