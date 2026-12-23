/**
 * The "game details" part of a feedback report (docs/feedback-plan.md, section 5): Build, Page,
 * Device, Screen, Graphics, Input, Settings, Tank, Run and Profile. Pure: the caller reads the
 * browser, the World and the Settings and hands plain values in; nothing here touches `window`,
 * `navigator`, Pixi or storage, and no rule runs. Only the fields the plan lists are kept, so a
 * name, an email, an account id or an address can never ride along. A field the caller leaves out
 * is left out of the result. The Files group lists the files left out of the report and why
 * (decision 130); the Errors group the last console errors and unhandled errors.
 */
import { clipErrorMessage, reportableErrors, type FeedbackError } from './feedback-errors';
import {
  FEEDBACK_FILE_FIELDS,
  FEEDBACK_LEFT_OUT_REASONS,
  type FeedbackLeftOut,
} from './feedback-form';

export type FeedbackArea = 'start' | 'menu' | 'game' | 'creator' | 'library' | 'viewer' | 'arena';
export type FeedbackInputDevice = 'keyboard-mouse' | 'touch' | 'gamepad';

export interface FeedbackBuild {
  version: string;
  commit?: string;
  /** ISO 8601, UTC. */
  buildTime?: string;
  /** Whether the build is a release image. */
  release?: boolean;
  /** The pull request number of a preview build; absent for production. */
  previewPr?: number;
}
export interface FeedbackPage {
  address?: string;
  area?: FeedbackArea;
}
export interface FeedbackDevice {
  browser?: string;
  browserVersion?: string;
  platform?: string;
  touch?: boolean;
  /** Installed app (standalone display mode) or a browser tab. */
  installed?: boolean;
  language?: string;
}
export interface FeedbackScreen {
  windowWidth?: number;
  windowHeight?: number;
  screenWidth?: number;
  screenHeight?: number;
  pixelRatio?: number;
  orientation?: 'portrait' | 'landscape';
  /** The game's own phone rule. */
  phone?: boolean;
  drawSize?: number;
}
export interface FeedbackGraphics {
  /** The WebGL renderer string. */
  renderer?: string;
  contextLostCount?: number;
}
export interface FeedbackInput {
  /** The most recently used device. */
  device?: FeedbackInputDevice;
  gamepadName?: string;
}
export interface FeedbackSettings {
  /** The chosen draw size, or null when not chosen. */
  drawSize?: number | null;
  soundVolume?: number;
  musicVolume?: number;
  shake?: boolean;
  efficient?: boolean;
  swapSticks?: boolean;
  aimAssist?: boolean;
  /** Keys `h1`..`h9` (keyboard and mouse) and `g1`..`g9` (gamepad), as in `Settings`. */
  bindings?: Record<string, string>;
}
export interface FeedbackTank {
  code?: string;
  /** From the stats function; the builder runs no rules. */
  tier?: number;
  health?: number;
  speed?: number;
  reward?: number;
}
export interface FeedbackRun {
  mode?: string;
  level?: number;
  growth?: number;
  health?: number;
  field?: number;
  mapPosition?: { x: number; y: number };
  fieldsCleared?: number;
  kills?: number;
  frames?: number;
  seed?: number;
  paused?: boolean;
}
export interface FeedbackProfile {
  slot?: number;
  formatVersion?: number;
}
/** Plan section 5, Files: the files left out of the report and why (decision 130). */
export interface FeedbackFilesGroup {
  leftOut: FeedbackLeftOut[];
}
/**
 * What the loading screen was doing when the player reported a problem (photoreal-only spec,
 * section 3, the `loading` group): technical device and network facts, no account details.
 */
export interface FeedbackLoading {
  /** The loading screen's state (`LoadingState`), for example `taking-long`. */
  state?: string;
  /** Why the report is allowed: a short word such as `no-webgl2` or `files-failing`. */
  reason?: string;
  bytesLoaded?: number;
  bytesTotal?: number;
  filesDone?: number;
  filesTotal?: number;
  /** The paths of up to 5 files that failed to load. */
  failedFiles?: string[];
  failedRetries?: number;
  secondsWaited?: number;
  online?: boolean;
  /** Where the files are kept: the browser's cache, or only in memory. */
  storage?: 'cache' | 'memory';
  /** Whether the device check had run when the report was made; false: no WebGL facts below. */
  deviceChecked?: boolean;
  webgl2?: boolean;
  /** The film shader compiled and linked. */
  shader?: boolean;
  /** The shader's log, cut at 500 characters. */
  shaderLog?: string;
  /** The error that ended the start, as text, cut at 500 characters and sent as it is (133). */
  error?: string;
}

/**
 * A report from the crash pop-up (photoreal-only spec, section 4b; `core/crash-report.ts` builds
 * it): the fault, the repair and what happened just before. Error text, stacks and log lines are
 * sent as they are (133).
 */
export interface FeedbackCrash {
  /** `repair`, `loop` or `page`. */
  kind?: string;
  name?: string;
  message?: string;
  stack?: string;
  componentStack?: string;
  /** Times in seconds since the page started. */
  repairSteps?: { step: string; start: number; duration: number; ended: string }[];
  contextLost?: number[];
  contextRestored?: number[];
  secondsSinceStart?: number;
  secondsSinceHidden?: number;
  visible?: boolean;
  /** The state of the rules' random generator. */
  randomState?: number;
  log?: string[];
  repairSucceeded?: boolean;
}

/** The most failed file names a report holds. */
export const FEEDBACK_LOADING_FAILED_FILES = 5;
/** The longest shader log, error text or file name a report holds. */
export const FEEDBACK_LOADING_TEXT_MAX = 500;

export interface FeedbackDetailsInput {
  build: FeedbackBuild;
  page?: FeedbackPage;
  device?: FeedbackDevice;
  screen?: FeedbackScreen;
  graphics?: FeedbackGraphics;
  input?: FeedbackInput;
  settings?: FeedbackSettings;
  tank?: FeedbackTank;
  run?: FeedbackRun;
  profile?: FeedbackProfile;
  files?: FeedbackFilesGroup;
  /** A report from the loading screen (photoreal-only spec, section 3). */
  loading?: FeedbackLoading;
  /** A report from the crash pop-up (photoreal-only spec, section 4b). */
  crash?: FeedbackCrash;
  /**
   * Plan section 5, Errors: the last 20 console errors and unhandled errors, oldest first, each
   * message cut at 500 characters (decision 132) and not scrubbed: unlike the page address, a
   * message goes as it is (decision 133).
   */
  errors?: FeedbackError[];
}

/** The report's details: the input's groups, each cut down to the listed fields. */
export type FeedbackDetails = FeedbackDetailsInput;

const BUILD_KEYS = ['version', 'commit', 'buildTime', 'release', 'previewPr'] as const;
const PAGE_KEYS = ['address', 'area'] as const;
const DEVICE_KEYS = [
  'browser',
  'browserVersion',
  'platform',
  'touch',
  'installed',
  'language',
] as const;
const SCREEN_KEYS = [
  'windowWidth',
  'windowHeight',
  'screenWidth',
  'screenHeight',
  'pixelRatio',
  'orientation',
  'phone',
  'drawSize',
] as const;
const GRAPHICS_KEYS = ['renderer', 'contextLostCount'] as const;
const INPUT_KEYS = ['device', 'gamepadName'] as const;
const SETTINGS_KEYS = [
  'drawSize',
  'soundVolume',
  'musicVolume',
  'shake',
  'efficient',
  'swapSticks',
  'aimAssist',
] as const;
const TANK_KEYS = ['code', 'tier', 'health', 'speed', 'reward'] as const;
const RUN_KEYS = [
  'mode',
  'level',
  'growth',
  'health',
  'field',
  'fieldsCleared',
  'kills',
  'frames',
  'seed',
  'paused',
] as const;
const PROFILE_KEYS = ['slot', 'formatVersion'] as const;
const BINDING_KEY = /^[hg][1-9]$/;

/** The listed keys of `source` that hold a value; `undefined` values are left out. */
function pick<T extends object>(source: T, keys: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

/**
 * The page address without anything personal: no query string, no fragment and no login part
 * (`user:password@`). An address that does not parse as an absolute URL is cut down to its plain
 * path (`/play`, without query or fragment); when it has no such path, nothing is sent. That also
 * drops scheme-relative addresses (`//user:password@host/play`), which carry a login part too.
 */
function reportableAddress(address: string): string {
  try {
    const url = new URL(address);
    // Other schemes (`ian:secret@host`) parse too, but their remainder is opaque: treat as unparsed.
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('not http(s)');
    url.search = '';
    url.hash = '';
    url.username = '';
    url.password = '';
    return url.href;
  } catch {
    return /^\/(?![/\\])[^?#]*/.exec(address)?.[0] ?? '';
  }
}

function bindingsOf(source: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(source)) {
    if (BINDING_KEY.test(key) && typeof source[key] === 'string') out[key] = source[key];
  }
  return out;
}

export function buildFeedbackDetails(input: FeedbackDetailsInput): FeedbackDetails {
  const details: FeedbackDetails = { build: pick(input.build, BUILD_KEYS) as FeedbackBuild };
  if (input.page) {
    const page = pick(input.page, PAGE_KEYS);
    if (page.address !== undefined) page.address = reportableAddress(page.address);
    details.page = page;
  }
  if (input.device) details.device = pick(input.device, DEVICE_KEYS);
  if (input.screen) details.screen = pick(input.screen, SCREEN_KEYS);
  if (input.graphics) details.graphics = pick(input.graphics, GRAPHICS_KEYS);
  if (input.input) details.input = pick(input.input, INPUT_KEYS);
  if (input.settings) {
    const settings = pick(input.settings, SETTINGS_KEYS);
    if (input.settings.bindings) settings.bindings = bindingsOf(input.settings.bindings);
    details.settings = settings;
  }
  if (input.tank) details.tank = pick(input.tank, TANK_KEYS);
  if (input.run) {
    const run = pick(input.run, RUN_KEYS);
    const at = input.run.mapPosition;
    if (at) run.mapPosition = { x: at.x, y: at.y };
    details.run = run;
  }
  if (input.profile) details.profile = pick(input.profile, PROFILE_KEYS);
  if (input.files) details.files = { leftOut: leftOutOf(input.files.leftOut) };
  if (input.loading) details.loading = loadingOf(input.loading);
  if (input.crash) details.crash = crashOf(input.crash);
  if (input.errors) details.errors = reportableErrors(input.errors);
  return details;
}

const CRASH_TEXT_MAX: Record<string, number> = {
  kind: 20,
  name: 100,
  message: FEEDBACK_LOADING_TEXT_MAX,
  stack: 4000,
  componentStack: 4000,
};
const CRASH_NUMBER_KEYS = ['secondsSinceStart', 'secondsSinceHidden', 'randomState'] as const;
const CRASH_FLAG_KEYS = ['visible', 'repairSucceeded'] as const;
const CRASH_TIME_KEYS = ['contextLost', 'contextRestored'] as const;

/** The crash group: only the listed fields, each of the right kind, cut and never cleaned. */
function crashOf(input: FeedbackCrash): FeedbackCrash {
  const source = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const number = (value: unknown) => (typeof value === 'number' ? value : 0);
  for (const [key, max] of Object.entries(CRASH_TEXT_MAX))
    if (typeof source[key] === 'string') out[key] = clipErrorMessage(source[key], max);
  for (const key of CRASH_NUMBER_KEYS)
    if (typeof source[key] === 'number' && Number.isFinite(source[key])) out[key] = source[key];
  for (const key of CRASH_FLAG_KEYS) if (typeof source[key] === 'boolean') out[key] = source[key];
  for (const key of CRASH_TIME_KEYS)
    if (Array.isArray(source[key])) out[key] = source[key].slice(-20).map(number);
  if (Array.isArray(input.repairSteps))
    out.repairSteps = input.repairSteps.slice(-20).map((step) => ({
      step: clipErrorMessage(String(step.step), 10),
      start: number(step.start),
      duration: number(step.duration),
      ended: clipErrorMessage(String(step.ended), 20),
    }));
  if (Array.isArray(input.log))
    out.log = input.log.slice(-50).map((line) => clipErrorMessage(String(line), 200));
  return out as FeedbackCrash;
}

const LOADING_TEXT_KEYS = ['state', 'reason'] as const;
const LOADING_NUMBER_KEYS = [
  'bytesLoaded',
  'bytesTotal',
  'filesDone',
  'filesTotal',
  'failedRetries',
  'secondsWaited',
] as const;
const LOADING_FLAG_KEYS = ['online', 'deviceChecked', 'webgl2', 'shader'] as const;
/** The text fields that hold what the browser said: cut, never cleaned (decision 133). */
const LOADING_LOG_KEYS = ['shaderLog', 'error'] as const;

/**
 * The loading group: only the listed fields, each of the right kind. Text is cut to length and
 * otherwise sent as it is; a field of another kind is dropped.
 */
function loadingOf(input: FeedbackLoading): FeedbackLoading {
  const source = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of LOADING_TEXT_KEYS)
    if (typeof source[key] === 'string') out[key] = clipErrorMessage(source[key], 60);
  for (const key of LOADING_NUMBER_KEYS)
    if (typeof source[key] === 'number' && Number.isFinite(source[key])) out[key] = source[key];
  for (const key of LOADING_FLAG_KEYS) if (typeof source[key] === 'boolean') out[key] = source[key];
  for (const key of LOADING_LOG_KEYS)
    if (typeof source[key] === 'string')
      out[key] = clipErrorMessage(source[key], FEEDBACK_LOADING_TEXT_MAX);
  if (input.storage === 'cache' || input.storage === 'memory') out.storage = input.storage;
  if (Array.isArray(input.failedFiles))
    out.failedFiles = input.failedFiles
      .filter((name): name is string => typeof name === 'string')
      .slice(0, FEEDBACK_LOADING_FAILED_FILES)
      .map((name) => clipErrorMessage(name, 200));
  return out as FeedbackLoading;
}

/** Only a known file with a known reason, and only those two fields. */
function leftOutOf(list: unknown): FeedbackLeftOut[] {
  if (!Array.isArray(list)) return [];
  const out: FeedbackLeftOut[] = [];
  for (const entry of list as Partial<Record<keyof FeedbackLeftOut, unknown>>[]) {
    const file = FEEDBACK_FILE_FIELDS.find((name) => name === entry?.file);
    const reason = FEEDBACK_LEFT_OUT_REASONS.find((name) => name === entry?.reason);
    if (file !== undefined && reason !== undefined) out.push({ file, reason });
  }
  return out;
}
