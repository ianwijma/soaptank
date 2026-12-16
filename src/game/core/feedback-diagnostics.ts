/**
 * The verbose file of a feedback report, `diagnostics.json.gz` (docs/feedback-plan.md, sections 4
 * and 5; decision 175): a live snapshot of the run (the checkpoint, when it can be read now), the
 * tanks that are on the field, the library's verdicts, every upgrade screen of the run, the last
 * events and frame times, the storage key names and the sync passes.
 *
 * Pure and read-only: the caller reads the browser (the storage names, the event log, the frame
 * ring) and hands the answers in. Nothing here changes the World or draws from a random
 * generator: `captureCheckpoint` only reads (a test fingerprints the World before and after). Every
 * part is made on its own: one that throws is left out and named in `omitted`, so a failing part
 * never fails the file. No account id, handle, author, publisher id or storage value goes in.
 */
import { AVATARS } from '../data/catalog';
import { captureCheckpoint, type CaptureRefusal } from '../simulation/checkpoint';
import { usability } from '../simulation/usable-tanks';
import type { World } from '../simulation/world';
import type { EnemySources } from './enemy-sources';
import type { FeedbackUpgrade, TankSource } from './feedback-details';
import { safeLiveState, type SafeLiveState } from './feedback-checkpoint';
import { tankSourceOf } from './feedback-library';
import {
  ownTankReports,
  rosterReports,
  subscriptionReports,
  type OwnTankReport,
  type RunPool,
  type RosterReport,
  type SubscriptionReport,
} from './feedback-tank-reasons';
import { DIAGNOSTICS_UPGRADES_MAX } from './feedback-world';
import { EDITOR_DRAFTS_STORAGE_KEYS, PROFILE_STORAGE_KEYS } from './profile-storage-keys';
import type { Subscription } from './subscriptions';
import type { Tank, TankDesign } from './types';

export const REDACTED = '[redacted]';
export { DIAGNOSTICS_UPGRADES_MAX };
/** The last sync passes the file lists. */
export const DIAGNOSTICS_SYNC_MAX = 10;
/**
 * The only names the file ever spells out; anything else, whatever it starts with, is only counted.
 * One list, so a new key forces an update here (a test checks each key the game writes). Where each
 * is defined:
 * - `soaptank.profile.v1`, `.2` to `.6`, `.selected`, `.one`: `core/profile-storage-keys.ts`
 *   (used by `services/profile-slots.ts`);
 * - `soaptank.editor-drafts.v1.1` to `.6`: the same file (used by `services/editor-drafts.ts`);
 * - `soaptank.update-dialog.dismissed`: `services/update-dialog-memory.ts`;
 * - `soaptank.uses.v1`: `services/use-reports.ts`;
 * - `soaptank.library-sync.v1`: `services/library-sync.ts`;
 * - `soaptank.subscription-sync.v1`: `services/subscription-sync.ts`;
 * - `soaptank.workshop.tier.v1`: `core/workshop-memory.ts`;
 * - `soaptank.editor-animation`: `services/editor-animation.ts`;
 * - `soaptank.arena-opponent.v1` (session): `services/arena-opponent.ts`;
 * - `soaptank.packs-seen`: `services/pack-seen.ts`;
 * - `soaptank.account.v1`, `soaptank.account.login-started`: `services/account-session.ts`.
 */
export const KNOWN_STORAGE_KEYS: ReadonlyArray<string | RegExp> = [
  // The names the profile and draft storage can really hold, from the constants it writes with.
  ...PROFILE_STORAGE_KEYS,
  ...EDITOR_DRAFTS_STORAGE_KEYS,
  'soaptank.update-dialog.dismissed',
  'soaptank.uses.v1',
  'soaptank.library-sync.v1',
  'soaptank.subscription-sync.v1',
  'soaptank.workshop.tier.v1',
  'soaptank.editor-animation',
  'soaptank.arena-opponent.v1',
  'soaptank.packs-seen',
  'soaptank.account.v1',
  'soaptank.account.login-started',
];
/** The service worker's cache: `soaptank-` and the build's 16 hex digits (`src/app/sw.js/route.ts`, `worker.js`). */
export const KNOWN_CACHE_NAME = /^soaptank-[0-9a-f]{16}$/;
/** The database the run store opens (`services/run-store.ts`); the game opens no other. */
export const KNOWN_DATABASES: readonly string[] = ['soaptank.runs'];

const isKnown = (name: string, known: ReadonlyArray<string | RegExp>) =>
  known.some((entry) => (typeof entry === 'string' ? entry === name : entry.test(name)));
export const isKnownStorageKey = (name: string) => isKnown(name, KNOWN_STORAGE_KEYS);

export interface DiagnosticsTank {
  uid: number;
  designId: string;
  x: number;
  y: number;
  rotation: number;
  life: number;
  maxLife: number;
}
export interface DiagnosticsEnemy extends DiagnosticsTank {
  field: string;
  /** No roster identity: it can hold a design's author. `designId` names the tank. */
  boss: boolean;
  pinata: boolean;
}
export type DiagnosticsAlly = Omit<DiagnosticsEnemy, 'field'>;

export interface DiagnosticsPoolTank {
  id: string;
  name: string;
  tier: number;
  source: TankSource;
  avatar: boolean;
  favorite: boolean;
}

export interface DiagnosticsEvent {
  /** Milliseconds since the page loaded. */
  t: number;
  frame?: number;
  kind: string;
  detail?: string;
}

export interface DiagnosticsSyncPass {
  at: number;
  status: string;
  counts?: Record<string, number>;
}

export interface FeedbackDiagnostics {
  format: 1;
  /** ISO time. */
  capturedAt: string;
  /** `world.stats.frames`; null while no run is on. */
  frame: number | null;
  /** The run now, read live: null while no run is on or after the size trimming dropped it. */
  live: { checkpoint: SafeLiveState } | { refused: CaptureRefusal } | null;
  player?: DiagnosticsTank;
  /** The camera follows the player: x and y are the player's, the area is `viewArea`. */
  camera?: { x: number; y: number; width: number; height: number; zoom: number };
  /** The state words of the random generators. No seed exists (decision 175). */
  rng?: { rules: number; suggest: number; pinata: number };
  enemies: DiagnosticsEnemy[];
  allies: DiagnosticsAlly[];
  upgradePool: DiagnosticsPoolTank[];
  library: {
    own: OwnTankReport[];
    subscribed: SubscriptionReport[];
    roster: RosterReport[];
  };
  upgrades: FeedbackUpgrade[];
  events: DiagnosticsEvent[];
  performance: { frameMs: number[] };
  storage: {
    local: Array<{ key: string; bytes: number }>;
    session: Array<{ key: string; bytes: number }>;
    /** The keys that are not the game's: counted, never named. */
    otherKeys: number;
    otherBytes: number;
    /** The game's own caches (`soaptank-` and a version) by name. */
    caches: string[];
    /** The caches that are not the game's: counted, never named. */
    otherCaches: number;
    /** The game's own databases (`soaptank.runs`) by name. */
    indexedDb: string[];
    /** The databases that are not the game's: counted, never named. */
    otherDatabases: number;
  };
  sync: DiagnosticsSyncPass[];
  renderer: Record<string, string | number | boolean>;
  /** The parts that failed to be made, by name. */
  omitted?: string[];
  /** The parts the size trimming dropped, by name, in the order they went. */
  trimmed?: string[];
}

/** The browser's storage as read: key names with the byte size of the value, never the value. */
export interface RawStorage {
  local: ReadonlyArray<{ key: string; bytes: number }>;
  session: ReadonlyArray<{ key: string; bytes: number }>;
  caches: readonly string[];
  indexedDb: readonly string[];
}

export interface DiagnosticsInput {
  capturedAt: string;
  /** The run (or test arena) on the stage, or null. */
  world: World | null;
  own: readonly TankDesign[];
  subscriptions: readonly Subscription[];
  /** The design a subscription draws as (`subscriptionDesign`), for its tier. */
  subscriptionDesign: (held: Subscription) => Pick<TankDesign, 'classId'> | null;
  enemySources: EnemySources;
  favorites: readonly string[];
  /** The tanks a run draws its upgrade offers from besides the built-in ones. */
  avatarLibrary: readonly TankDesign[];
  upgrades: readonly FeedbackUpgrade[];
  /**
   * The browser and service reads are handed in as functions, so that each one runs inside its own
   * guard: one that throws leaves its part out (named in `omitted`) and nothing else.
   */
  events: () => readonly DiagnosticsEvent[];
  frameMs: () => readonly number[];
  storage: () => RawStorage;
  sync: () => readonly DiagnosticsSyncPass[];
  renderer: () => Record<string, string | number | boolean | undefined>;
  /** Values no name or detail may hold: the account id and handle, the profile id. */
  protect?: readonly string[];
}

/** The names that identify a person in the data handed in: no event or key may hold one. */
const SHORTEST_NAME = 4;
function namesIn(input: DiagnosticsInput): string[] {
  const names: string[] = [];
  for (const held of input.subscriptions) {
    names.push(held.publisherId ?? '');
    if (typeof held.handle === 'string') names.push(held.handle);
  }
  for (const design of [...input.own, ...input.avatarLibrary]) {
    names.push(design.author, design.keptFrom?.maker ?? '');
  }
  return names.filter((name) => typeof name === 'string' && name.length >= SHORTEST_NAME);
}

const tankOf = (tank: Tank): DiagnosticsTank => ({
  uid: tank.uid,
  designId: tank.design.id,
  x: tank.x,
  y: tank.y,
  rotation: tank.rotation,
  life: tank.life,
  maxLife: tank.maxLife,
});

const npcOf = (
  tank: Pick<Tank, 'uid' | 'design' | 'life' | 'maxLife' | 'boss'> & {
    pinata?: boolean;
  },
  pose: { x: number; y: number; rotation: number },
): DiagnosticsAlly => ({
  uid: tank.uid,
  designId: tank.design.id,
  x: pose.x,
  y: pose.y,
  rotation: pose.rotation,
  life: tank.life,
  maxLife: tank.maxLife,
  boss: tank.boss === true,
  pinata: tank.pinata === true,
});

/** Every enemy of the fields the run holds: the current one live, the others as the cache has them. */
function enemiesOf(world: World): DiagnosticsEnemy[] {
  const out: DiagnosticsEnemy[] = [];
  for (const field of world.fields.values()) {
    const label = `${field.col},${field.row}`;
    if (field === world.currentWrapper) {
      for (const tank of field.enemies)
        if (!tank.dead) out.push({ field: label, ...npcOf(tank, tank) });
      continue;
    }
    for (const entry of world.cache.get(field.col, field.row)?.enemies ?? [])
      if (!entry.tank.dead) out.push({ field: label, ...npcOf(entry.tank, entry) });
  }
  return out;
}

/** The tanks the upgrade screen can ever offer, with where each comes from. */
function upgradePoolOf(input: DiagnosticsInput): DiagnosticsPoolTank[] {
  const out: DiagnosticsPoolTank[] = [];
  const seen = new Set<string>();
  for (const tank of [...AVATARS, ...input.avatarLibrary]) {
    if (seen.has(tank.id)) continue;
    const found = usability(tank);
    if (!found) continue;
    seen.add(tank.id);
    out.push({
      id: tank.id,
      name: tank.name,
      tier: found.tier,
      source: tankSourceOf(tank.id, input.own, input.subscriptions) ?? 'builtin',
      avatar: tank.avatar,
      favorite: input.favorites.includes(tank.id),
    });
  }
  return out;
}

/** The text with the private values out: any with an `@`, or holding a protected value, goes. */
function redactor(protect: readonly string[] = []) {
  const values = protect.filter((value) => value.length > 0);
  const unsafe = (text: string) =>
    text.includes('@') || values.some((value) => text.includes(value));
  return (text: string) => (unsafe(text) ? REDACTED : text);
}

/** The storage as the file lists it: the game's keys by name, every other key only counted. */
function storageOf(
  raw: RawStorage,
  redact: (text: string) => string,
): FeedbackDiagnostics['storage'] {
  let otherKeys = 0;
  let otherBytes = 0;
  const named = (keys: RawStorage['local']) => {
    const out: Array<{ key: string; bytes: number }> = [];
    for (const { key, bytes } of keys) {
      if (isKnownStorageKey(key)) out.push({ key: redact(key), bytes });
      else {
        otherKeys += 1;
        otherBytes += bytes;
      }
    }
    return out;
  };
  const local = named(raw.local);
  const session = named(raw.session);
  return {
    local,
    session,
    otherKeys,
    otherBytes,
    // Only the game's own caches and databases (exact names) are named; every other one is only
    // counted.
    caches: raw.caches.filter((name) => KNOWN_CACHE_NAME.test(name)).map(redact),
    otherCaches: raw.caches.filter((name) => !KNOWN_CACHE_NAME.test(name)).length,
    indexedDb: raw.indexedDb.filter((name) => KNOWN_DATABASES.includes(name)).map(redact),
    otherDatabases: raw.indexedDb.filter((name) => !KNOWN_DATABASES.includes(name)).length,
  };
}

/**
 * The diagnostics for the state handed in. Never throws on a failing part: that part is left out
 * (an empty list or no value) and named in `omitted`.
 */
export function buildFeedbackDiagnostics(input: DiagnosticsInput): FeedbackDiagnostics {
  const { world } = input;
  const omitted: string[] = [];
  const redact = redactor([...(input.protect ?? []), ...namesIn(input)]);
  const part = <T>(name: string, read: () => T, fallback: T): T => {
    try {
      return read();
    } catch {
      omitted.push(name);
      return fallback;
    }
  };

  const run = world && !world.arena ? world : null;
  const runPool: RunPool | undefined = run
    ? { enemySources: run.enemySources, localTanks: run.localTanks }
    : undefined;
  const diagnostics: FeedbackDiagnostics = {
    format: 1,
    capturedAt: input.capturedAt,
    frame: part('frame', () => world?.stats.frames ?? null, null),
    live: part(
      'live',
      () => {
        if (!world) return null;
        // Read only: the same read a save takes, never written to the run store.
        const result = captureCheckpoint(world);
        return result.safe
          ? { checkpoint: safeLiveState(result.checkpoint) }
          : { refused: result.reason };
      },
      null,
    ),
    enemies: part('enemies', () => (world ? enemiesOf(world) : []), []),
    allies: part(
      'allies',
      () =>
        world
          ? world
              .runtimeFor(world.currentWrapper)
              .allies.filter((ally) => !ally.dead)
              .map((ally) => npcOf(ally, ally))
          : [],
      [],
    ),
    upgradePool: part('upgradePool', () => upgradePoolOf(input), []),
    library: {
      // A run holds the pool it began (or was restored) with, not today's library.
      own: part('library.own', () => ownTankReports(input.own, input.enemySources, runPool), []),
      subscribed: part(
        'library.subscribed',
        () =>
          subscriptionReports(
            input.subscriptions,
            input.enemySources,
            input.subscriptionDesign,
            runPool,
          ),
        [],
      ),
      roster: part('library.roster', () => (run ? rosterReports(run.roster) : []), []),
    },
    upgrades: part(
      'upgrades',
      () => input.upgrades.slice(-DIAGNOSTICS_UPGRADES_MAX).map((entry) => ({ ...entry })),
      [],
    ),
    events: part(
      'events',
      () =>
        input.events().map((event) => ({
          ...event,
          kind: redact(event.kind),
          ...(event.detail !== undefined && { detail: redact(event.detail) }),
        })),
      [],
    ),
    performance: { frameMs: part('performance', () => [...input.frameMs()], []) },
    storage: part('storage', () => storageOf(input.storage(), redact), {
      local: [],
      session: [],
      otherKeys: 0,
      otherBytes: 0,
      caches: [],
      otherCaches: 0,
      indexedDb: [],
      otherDatabases: 0,
    }),
    sync: part(
      'sync',
      () =>
        input
          .sync()
          .slice(-DIAGNOSTICS_SYNC_MAX)
          .map(({ at, status, counts }) => ({
            at,
            status,
            ...(counts && { counts: { ...counts } }),
          })),
      [],
    ),
    renderer: part(
      'renderer',
      () => {
        const out: Record<string, string | number | boolean> = {};
        for (const [key, value] of Object.entries(input.renderer()))
          if (value !== undefined) out[key] = value;
        return out;
      },
      {},
    ),
  };
  part(
    'world',
    () => {
      if (!world) return;
      diagnostics.player = tankOf(world.player);
      diagnostics.camera = {
        x: world.player.x,
        y: world.player.y,
        width: world.viewArea.width,
        height: world.viewArea.height,
        zoom: world.viewZoom,
      };
      diagnostics.rng = {
        rules: world.rng.state,
        suggest: world.suggestRng.state,
        pinata: world.pinataRng.state,
      };
    },
    undefined,
  );
  if (omitted.length > 0) diagnostics.omitted = omitted;
  return diagnostics;
}

/**
 * The size trims, in the order they apply when the file is over its caps (spec section 3): the
 * frame times, the events, the live checkpoint, then the enemies and allies. Each returns the file
 * without that part, or null when there is nothing of it left to drop.
 */
export const DIAGNOSTICS_TRIMS: ReadonlyArray<{
  name: string;
  apply: (from: FeedbackDiagnostics) => FeedbackDiagnostics | null;
}> = [
  {
    name: 'performance.frameMs',
    apply: (from) =>
      from.performance.frameMs.length > 0
        ? { ...from, performance: { ...from.performance, frameMs: [] } }
        : null,
  },
  {
    name: 'events',
    apply: (from) => (from.events.length > 0 ? { ...from, events: [] } : null),
  },
  {
    // A refusal stays: it is small and says why there is no checkpoint.
    name: 'live.checkpoint',
    apply: (from) => (from.live && 'checkpoint' in from.live ? { ...from, live: null } : null),
  },
  {
    name: 'enemies',
    apply: (from) =>
      from.enemies.length > 0 || from.allies.length > 0
        ? { ...from, enemies: [], allies: [] }
        : null,
  },
];

/**
 * The file with the trims applied, in order, until `over` no longer says it is too large (it may
 * answer later: the zipped size is only known once zipped).
 */
export async function trimDiagnostics(
  diagnostics: FeedbackDiagnostics,
  over: (json: string) => boolean | Promise<boolean>,
): Promise<{ diagnostics: FeedbackDiagnostics; json: string; fits: boolean }> {
  let current = diagnostics;
  let json = JSON.stringify(current);
  let tooLarge = await over(json);
  for (const trim of DIAGNOSTICS_TRIMS) {
    if (!tooLarge) break;
    const next = trim.apply(current);
    if (!next) continue;
    current = { ...next, trimmed: [...(current.trimmed ?? []), trim.name] };
    json = JSON.stringify(current);
    tooLarge = await over(json);
  }
  return { diagnostics: current, json, fits: !tooLarge };
}
