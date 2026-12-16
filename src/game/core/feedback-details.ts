/**
 * The "game details" part of a feedback report (docs/feedback-plan.md, section 5): Build, Page,
 * Device, Screen, Graphics, Input, Settings, Tank, Run and Profile. Pure: the caller reads the
 * browser, the World and the Settings and hands plain values in; nothing here touches `window`,
 * `navigator`, Pixi or storage, and no rule runs. Only the fields the plan lists are kept, so a
 * name, an email, an account id or an address can never ride along. A field the caller leaves out
 * is left out of the result. The Files group lists the files left out of the report and why
 * (decision 130); the Errors group the last console errors and unhandled errors.
 */
import type { FrameScreen } from './app-frame';
import { reportableErrors, type FeedbackError } from './feedback-errors';
import {
  FEEDBACK_FILE_FIELDS,
  FEEDBACK_LEFT_OUT_REASONS,
  type FeedbackLeftOut,
} from './feedback-form';

export type FeedbackArea = 'menu' | 'game' | 'creator' | 'library' | 'viewer' | 'arena';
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
  vendor?: string;
  webgl?: 1 | 2;
  maxTextureSize?: number;
  contextLostCount?: number;
  /** The draw size in effect. */
  drawSize?: number;
  fps?: number;
  frameMsP95?: number;
  frameMsMax?: number;
}
export interface FeedbackInput {
  /** The most recently used device. */
  device?: FeedbackInputDevice;
  gamepadName?: string;
}
/** Where a tank in the report comes from. */
export type TankSource = 'builtin' | 'own' | 'subscribed' | 'pack';
export const FEEDBACK_TANK_SOURCES: readonly TankSource[] = [
  'builtin',
  'own',
  'subscribed',
  'pack',
];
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
  /** The tank's id and name: no author or account name (spec, Q3). */
  id?: string;
  name?: string;
  source?: TankSource;
  /** `design.sourceCode`. */
  code?: string;
  /** From the stats function; the builder runs no rules. */
  tier?: number;
  classId?: number;
  health?: number;
  maxHealth?: number;
  speed?: number;
  reward?: number;
  avatar?: boolean;
  /** The design id of each level, `progression.history`. */
  history?: string[];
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
  enemiesAlive?: number;
  alliesAlive?: number;
  bossActive?: boolean;
  /** `stats.frames` of the run.json sent, or null when none is sent. */
  savedRunFrames?: number | null;
}
export type FeedbackEnemyMix = 'builtin' | 'mixed' | 'community';
export interface FeedbackSyncSummary {
  loggedIn: boolean;
  status: 'done' | 'offline' | 'logged-out' | 'skipped' | 'never' | 'syncing';
  counts?: Record<string, number>;
  secondsAgo?: number;
}
export interface FeedbackLibrary {
  own?: number;
  ownAvatars?: number;
  ownEnemies?: number;
  subscribed?: number;
  subscribedEnemies?: number;
  subscribedDeleted?: number;
  /** Subscriptions whose code fails to decode. */
  undecodable?: number;
  packOn?: boolean;
  packTanks?: number | null;
  enemyMix?: FeedbackEnemyMix;
  enemySources?: string[];
  roster?: {
    units: number;
    distinctTanks: number;
    builtin: number;
    own: number;
    subscribed: number;
    fallbacks?: number;
  };
  upgradePool?: {
    builtin: number;
    own: number;
    subscribed: number;
    byTier: Record<string, number>;
  };
  favorites?: number;
  sync?: FeedbackSyncSummary;
}
export interface FeedbackUpgradeChoice {
  id: string;
  tier?: number;
  source?: TankSource;
}
/** The last upgrade screen of this run. */
export interface FeedbackUpgrade {
  level: number;
  frame: number;
  offers: FeedbackUpgradeChoice[];
  suggested: FeedbackUpgradeChoice[];
  chosen?: string | null;
}
export interface FeedbackApp {
  screen?: FrameScreen;
  overlay?: string | null;
  worldMode?: string;
  online?: boolean;
  slots?: number;
  serviceWorker?: { controlled: boolean; version?: string; updateWaiting?: boolean };
  storage?: { usageBytes?: number; quotaBytes?: number; persisted?: boolean };
  /** The groups whose collection failed: group names only, never a message. */
  collectErrors?: string[];
}
export interface FeedbackProfile {
  slot?: number;
  formatVersion?: number;
}
/** Plan section 5, Files: the files left out of the report and why (decision 130). */
export interface FeedbackFilesGroup {
  leftOut: FeedbackLeftOut[];
}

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
  library?: FeedbackLibrary;
  upgrade?: FeedbackUpgrade;
  app?: FeedbackApp;
  profile?: FeedbackProfile;
  files?: FeedbackFilesGroup;
  /**
   * Plan section 5, Errors: the last 20 console errors and unhandled errors, oldest first, each
   * message cut at 500 characters (decision 132) and not scrubbed: unlike the page address, a
   * message goes as it is (decision 133).
   */
  errors?: FeedbackError[];
}

/** The report's details: the input's groups, each cut down to the listed fields. */
export type FeedbackDetails = FeedbackDetailsInput;

/** What only the browser answers later: the saved run's frame count and the storage estimate. */
export interface FeedbackLateDetails {
  /** `stats.frames` of the run read for the run file, or null when none was read. */
  savedRunFrames: number | null;
  storage?: FeedbackApp['storage'];
  /** Lookups that ran past their bound (`run:timeout`, `storage:timeout`), named in the details. */
  collectErrors?: string[];
}

/** True when the run group describes a run in progress, not only the saved run's frame count. */
export function isLiveRun(run: FeedbackRun | undefined): boolean {
  return !!run && Object.keys(run).some((key) => key !== 'savedRunFrames');
}

/** The late answers joined to the details; the details as they are when there are none. */
export function withLateDetails(
  details: FeedbackDetailsInput,
  late: FeedbackLateDetails | undefined,
): FeedbackDetailsInput {
  if (!late) return details;
  // With no live run (Feedback opened from the menu) a saved run still gets its frame count, in a
  // group holding only that field; `isLiveRun` tells that group from a run in progress.
  const run = details.run
    ? { ...details.run, savedRunFrames: late.savedRunFrames }
    : late.savedRunFrames !== null
      ? { savedRunFrames: late.savedRunFrames }
      : undefined;
  // Applying the same answer twice (the shown details, then a send) names a lookup once.
  const named = new Set([...(details.app?.collectErrors ?? []), ...(late.collectErrors ?? [])]);
  return {
    ...details,
    ...(run && { run }),
    app: {
      ...details.app,
      ...(late.storage && { storage: late.storage }),
      ...(named.size > 0 && { collectErrors: [...named] }),
    },
  };
}

/**
 * The details a send submits: built after the late lookups are awaited, so the frame count always
 * comes from the same read as the run file. A lookup that fails leaves its fields out; the report
 * still goes.
 */
export async function finalFeedbackDetails(
  details: FeedbackDetailsInput,
  late: Promise<FeedbackLateDetails> | undefined,
): Promise<FeedbackDetails> {
  const answered = late ? await late.catch(() => undefined) : undefined;
  return buildFeedbackDetails(withLateDetails(details, answered));
}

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
const GRAPHICS_KEYS = [
  'renderer',
  'vendor',
  'webgl',
  'maxTextureSize',
  'contextLostCount',
  'drawSize',
  'fps',
  'frameMsP95',
  'frameMsMax',
] as const;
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
const TANK_KEYS = [
  'id',
  'name',
  'source',
  'code',
  'tier',
  'classId',
  'health',
  'maxHealth',
  'speed',
  'reward',
  'avatar',
] as const;
/** At most this many levels of a tank's history (one per level: 9 is the most a run has). */
export const FEEDBACK_HISTORY_MAX = 9;
export const FEEDBACK_OFFERS_MAX = 3;
export const FEEDBACK_SUGGESTED_MAX = 4;
export const FEEDBACK_TIERS_MAX = 10;
const TEXT_MAX = 200;
const LIBRARY_KEYS = [
  'own',
  'ownAvatars',
  'ownEnemies',
  'subscribed',
  'subscribedEnemies',
  'subscribedDeleted',
  'undecodable',
  'packOn',
  'packTanks',
  'enemyMix',
  'favorites',
] as const;
const ROSTER_KEYS = [
  'units',
  'distinctTanks',
  'builtin',
  'own',
  'subscribed',
  'fallbacks',
] as const;
const APP_KEYS = ['screen', 'overlay', 'worldMode', 'online', 'slots'] as const;
const SERVICE_WORKER_KEYS = ['controlled', 'version', 'updateWaiting'] as const;
const STORAGE_KEYS = ['usageBytes', 'quotaBytes', 'persisted'] as const;
const SYNC_STATUSES = ['done', 'offline', 'logged-out', 'skipped', 'never', 'syncing'] as const;
const ENEMY_MIXES = ['builtin', 'mixed', 'community'] as const;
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
  'enemiesAlive',
  'alliesAlive',
  'bossActive',
  'savedRunFrames',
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
  if (input.graphics) {
    const graphics = pick(input.graphics, GRAPHICS_KEYS);
    for (const key of ['renderer', 'vendor'] as const)
      if (typeof graphics[key] === 'string') graphics[key] = graphics[key].slice(0, TEXT_MAX);
    details.graphics = graphics;
  }
  if (input.input) details.input = pick(input.input, INPUT_KEYS);
  if (input.settings) {
    const settings = pick(input.settings, SETTINGS_KEYS);
    if (input.settings.bindings) settings.bindings = bindingsOf(input.settings.bindings);
    details.settings = settings;
  }
  if (input.tank) {
    const tank = pick(input.tank, TANK_KEYS);
    for (const key of ['id', 'name', 'code'] as const)
      if (typeof tank[key] === 'string') tank[key] = tank[key].slice(0, TEXT_MAX);
    if (tank.source !== undefined && !FEEDBACK_TANK_SOURCES.includes(tank.source))
      delete tank.source;
    if (Array.isArray(input.tank.history))
      tank.history = input.tank.history
        .slice(-FEEDBACK_HISTORY_MAX)
        .map((id) => String(id).slice(0, TEXT_MAX));
    details.tank = tank;
  }
  if (input.run) {
    const run = pick(input.run, RUN_KEYS);
    const at = input.run.mapPosition;
    if (at) run.mapPosition = { x: at.x, y: at.y };
    details.run = run;
  }
  if (input.library) details.library = libraryOf(input.library);
  if (input.upgrade) details.upgrade = upgradeOf(input.upgrade);
  if (input.app) details.app = appOf(input.app);
  if (input.profile) details.profile = pick(input.profile, PROFILE_KEYS);
  if (input.files) details.files = { leftOut: leftOutOf(input.files.leftOut) };
  if (input.errors) details.errors = reportableErrors(input.errors);
  return details;
}

const text = (value: unknown, max = TEXT_MAX) =>
  typeof value === 'string' ? value.slice(0, max) : undefined;

function choicesOf(list: unknown, max: number): FeedbackUpgradeChoice[] {
  if (!Array.isArray(list)) return [];
  const out: FeedbackUpgradeChoice[] = [];
  for (const entry of list.slice(0, max) as Partial<FeedbackUpgradeChoice>[]) {
    const id = text(entry?.id);
    if (id === undefined) continue;
    const choice: FeedbackUpgradeChoice = { id };
    if (typeof entry.tier === 'number') choice.tier = entry.tier;
    if (entry.source !== undefined && FEEDBACK_TANK_SOURCES.includes(entry.source))
      choice.source = entry.source;
    out.push(choice);
  }
  return out;
}

/** The last upgrade screen: its offers and suggestions are cut to the most a screen shows. */
function upgradeOf(source: FeedbackUpgrade): FeedbackUpgrade {
  const upgrade: FeedbackUpgrade = {
    level: source.level,
    frame: source.frame,
    offers: choicesOf(source.offers, FEEDBACK_OFFERS_MAX),
    suggested: choicesOf(source.suggested, FEEDBACK_SUGGESTED_MAX),
  };
  if (source.chosen !== undefined) upgrade.chosen = text(source.chosen) ?? null;
  return upgrade;
}

function libraryOf(source: FeedbackLibrary): FeedbackLibrary {
  const library = pick(source, LIBRARY_KEYS);
  if (library.enemyMix !== undefined && !ENEMY_MIXES.includes(library.enemyMix))
    delete library.enemyMix;
  if (Array.isArray(source.enemySources))
    library.enemySources = source.enemySources.slice(0, 20).map((id) => String(id).slice(0, 64));
  if (source.roster) library.roster = pick(source.roster, ROSTER_KEYS) as FeedbackLibrary['roster'];
  const pool = source.upgradePool;
  if (pool) {
    const byTier: Record<string, number> = {};
    for (const tier of Object.keys(pool.byTier ?? {}).slice(0, FEEDBACK_TIERS_MAX))
      byTier[tier.slice(0, 3)] = pool.byTier[tier];
    library.upgradePool = {
      builtin: pool.builtin,
      own: pool.own,
      subscribed: pool.subscribed,
      byTier,
    };
  }
  const sync = source.sync;
  if (sync && SYNC_STATUSES.includes(sync.status)) {
    library.sync = { loggedIn: sync.loggedIn === true, status: sync.status };
    if (sync.counts) {
      const counts: Record<string, number> = {};
      for (const key of ['pushed', 'pulled', 'deleted', 'both'])
        if (typeof sync.counts[key] === 'number') counts[key] = sync.counts[key];
      library.sync.counts = counts;
    }
    if (typeof sync.secondsAgo === 'number') library.sync.secondsAgo = sync.secondsAgo;
  }
  return library;
}

function appOf(source: FeedbackApp): FeedbackApp {
  const app = pick(source, APP_KEYS);
  if (source.serviceWorker) {
    const worker = pick(source.serviceWorker, SERVICE_WORKER_KEYS);
    if (worker.version !== undefined) worker.version = text(worker.version, 40);
    app.serviceWorker = worker as FeedbackApp['serviceWorker'];
  }
  if (source.storage) app.storage = pick(source.storage, STORAGE_KEYS);
  if (Array.isArray(source.collectErrors))
    app.collectErrors = source.collectErrors.slice(0, 12).map((name) => String(name).slice(0, 30));
  return app;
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
