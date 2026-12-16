import { describe, expect, test } from 'bun:test';
import { BASE_KEY, SELECTED_KEY, SLOT_COUNT, slotKey } from '../src/game/services/profile-slots';
import { key as editorDraftsKey } from '../src/game/services/editor-drafts';
import { KEY as UPDATE_DIALOG_KEY } from '../src/game/services/update-dialog-memory';
import { KEY as EDITOR_ANIMATION_KEY } from '../src/game/services/editor-animation';
import { KEY as ARENA_OPPONENT_KEY } from '../src/game/services/arena-opponent';
import { KEY as PACKS_SEEN_KEY } from '../src/game/services/pack-seen';
import { DATABASE as RUN_DATABASE } from '../src/game/services/run-store';
import { USE_REPORT_KEY } from '../src/game/services/use-reports';
import { SYNC_KEY } from '../src/game/services/library-sync';
import { SUB_SYNC_KEY } from '../src/game/services/subscription-sync';
import { WORKSHOP_TIER_KEY } from '../src/game/core/workshop-memory';
import { HINT_KEY, STARTED_KEY } from '../src/game/services/account-session';
import {
  buildFeedbackDiagnostics,
  DIAGNOSTICS_TRIMS,
  DIAGNOSTICS_UPGRADES_MAX,
  isKnownStorageKey,
  KNOWN_CACHE_NAME,
  KNOWN_DATABASES,
  REDACTED,
  trimDiagnostics,
  type DiagnosticsInput,
  type FeedbackDiagnostics,
} from '../src/game/core/feedback-diagnostics';
import { buildFeedbackDetails } from '../src/game/core/feedback-details';
import { summarizeLibrary } from '../src/game/core/feedback-library';
import {
  feedbackRunExtras,
  feedbackTank,
  feedbackUpgradeOpened,
} from '../src/game/core/feedback-world';
import {
  DEFAULT_ENEMY_SOURCES,
  LIBRARY_SOURCE,
  SUBSCRIBED_SOURCE,
  WEEKLY_PACK_SOURCE,
} from '../src/game/core/enemy-sources';
import type { Subscription } from '../src/game/core/subscriptions';
import type { TankDesign } from '../src/game/core/types';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { World, emptyInput } from '../src/game/simulation/world';
import { fingerprint } from '../tools/recorded-runs/fingerprint';

const ACCOUNT_ID = 'acct-SENTINEL-0123456789abcdef';
const HANDLE = 'SENTINEL-handle';
const EMAIL = 'SENTINEL-email@example.com';
const TOKEN = 'SENTINEL-turnstile-token';
const PROFILE_ID = 'SENTINEL-profile-id';
const AUTHOR = 'SENTINEL-author';
const PUBLISHER = 'SENTINEL-publisher';
const SENTINELS = [ACCOUNT_ID, HANDLE, EMAIL, TOKEN, PROFILE_ID, AUTHOR, PUBLISHER];

const ownAvatar: TankDesign = {
  ...STARTER,
  id: 'L1',
  name: 'First Tank',
  author: AUTHOR,
  avatar: true,
};
const ownEnemy: TankDesign = { ...ENEMIES[0], id: 'L2', name: 'Own enemy', avatar: false };

function subscription(id: string, extra: Partial<Subscription> = {}): Subscription {
  return {
    id,
    version: 1,
    code: 'not-a-code',
    name: `Tank ${id}`,
    handle: HANDLE,
    publisherId: PUBLISHER,
    latestVersion: 1,
    seenVersion: 1,
    uses: 0,
    ...extra,
  };
}

// The run's pool is the library's enemy tank: the library verdicts follow the pool.
function runningWorld(frames = 30) {
  const world = new World(
    [ownEnemy],
    [],
    5,
    undefined,
    undefined,
    [ownAvatar],
    undefined,
    false,
    false,
    { mix: 'mixed', sources: [LIBRARY_SOURCE, SUBSCRIBED_SOURCE, WEEKLY_PACK_SOURCE] },
  );
  world.spawnEnemy(ENEMIES[0], { x: 120, y: -80 });
  world.spawnAlly(ENEMIES[1], { x: -60, y: 40 });
  for (let i = 0; i < frames; i++) world.step(emptyInput());
  return world;
}

function upgradeWorld() {
  const world = new World([ownEnemy], [], 5, undefined, undefined, [ownAvatar]);
  world.growth = world.growthLength;
  world.step(emptyInput());
  expect(world.mode).toBe('upgrade');
  return world;
}

function inputFor(world: World | null, extra: Partial<DiagnosticsInput> = {}): DiagnosticsInput {
  return {
    capturedAt: '2026-12-17T10:00:00.000Z',
    world,
    own: [ownAvatar, ownEnemy],
    subscriptions: [subscription('s1'), subscription('s2', { pack: '2026-12-14' })],
    subscriptionDesign: () => null,
    enemySources: world?.enemySources ?? DEFAULT_ENEMY_SOURCES,
    favorites: [],
    avatarLibrary: [ownAvatar],
    upgrades: [],
    events: () => [{ t: 5, kind: 'screen', detail: 'game/-' }],
    frameMs: () => [16.7, 16.6],
    storage: () => ({
      local: [{ key: 'soaptank.profile.v1', bytes: 100 }],
      session: [],
      caches: ['soaptank-0123456789abcdef', 'workbox-precache', `other-${'x'.repeat(8)}`],
      indexedDb: ['soaptank.runs', 'firebase-installations', 'localforage'],
    }),
    sync: () => [{ at: 7, status: 'done', counts: { pushed: 1, pulled: 0, deleted: 0, both: 0 } }],
    renderer: () => ({ renderer: 'GPU', webgl: 2, maxTextureSize: 4096, missing: undefined }),
    ...extra,
  };
}

const rngWords = (world: World) => [world.rng.state, world.suggestRng.state, world.pinataRng.state];

describe('the diagnostics builder', () => {
  test('a running World gives the whole shape', () => {
    const world = runningWorld();
    const diag = buildFeedbackDiagnostics(
      inputFor(world, {
        enemySources: { mix: 'mixed', sources: ['library', 'subscribed'] },
        upgrades: [{ level: 2, frame: 10, offers: [{ id: 'a' }], suggested: [], chosen: 'a' }],
      }),
    );
    expect(diag.format).toBe(1);
    expect(diag.capturedAt).toBe('2026-12-17T10:00:00.000Z');
    expect(diag.frame).toBe(world.stats.frames);
    expect(diag.live && 'checkpoint' in diag.live).toBe(true);
    expect(diag.player).toMatchObject({
      designId: world.player.design.id,
      life: world.player.life,
      maxLife: world.player.maxLife,
    });
    expect(diag.camera).toEqual({
      x: world.player.x,
      y: world.player.y,
      width: world.viewArea.width,
      height: world.viewArea.height,
      zoom: world.viewZoom,
    });
    // The state words only: there is no seed.
    expect(diag.rng).toEqual({
      rules: world.rng.state,
      suggest: world.suggestRng.state,
      pinata: world.pinataRng.state,
    });
    expect(JSON.stringify(diag)).not.toContain('"seed"');
    expect(diag.enemies.length).toBeGreaterThan(0);
    expect(diag.enemies[0]).toMatchObject({ boss: false, pinata: expect.any(Boolean) });
    expect(diag.upgradePool.some((tank) => tank.id === 'L1' && tank.source === 'own')).toBe(true);
    expect(diag.library.own.map((tank) => tank.id)).toEqual(['L1', 'L2']);
    expect(diag.library.subscribed.map((held) => held.id)).toEqual(['s1', 's2']);
    expect(diag.library.subscribed[0]).toMatchObject({ enemy: 'no', reason: 'undecodable' });
    expect(diag.library.roster.length).toBeGreaterThan(0);
    expect(diag.upgrades).toHaveLength(1);
    expect(diag.events).toEqual([{ t: 5, kind: 'screen', detail: 'game/-' }]);
    expect(diag.performance.frameMs).toEqual([16.7, 16.6]);
    expect(diag.storage.local).toEqual([{ key: 'soaptank.profile.v1', bytes: 100 }]);
    // The game's own caches and databases are named; every other one is only counted.
    expect(diag.storage.caches).toEqual(['soaptank-0123456789abcdef']);
    expect(diag.storage.otherCaches).toBe(2);
    expect(diag.storage.indexedDb).toEqual(['soaptank.runs']);
    expect(diag.storage.otherDatabases).toBe(2);
    expect(JSON.stringify(diag.storage)).not.toContain('workbox');
    expect(JSON.stringify(diag.storage)).not.toContain('firebase');
    expect(diag.sync).toEqual([
      { at: 7, status: 'done', counts: { pushed: 1, pulled: 0, deleted: 0, both: 0 } },
    ]);
    // An undefined renderer value is left out.
    expect(diag.renderer).toEqual({ renderer: 'GPU', webgl: 2, maxTextureSize: 4096 });
    expect(diag.omitted).toBeUndefined();
    expect(diag.trimmed).toBeUndefined();
  });

  test('the upgrade screen has no checkpoint: the refusal is said, and the file is still made', () => {
    const diag = buildFeedbackDiagnostics(inputFor(upgradeWorld()));
    expect(diag.live).toEqual({ refused: 'upgrade' });
    expect(diag.player).toBeDefined();
  });

  test('the test arena is refused, no World gives no live part', () => {
    const arena = new World([ENEMIES[0]], [], 5, undefined, undefined, [ownAvatar]);
    Object.assign(arena, { arena: true });
    const diag = buildFeedbackDiagnostics(inputFor(arena));
    expect(diag.live).toEqual({ refused: 'arena' });
    expect(diag.library.roster).toEqual([]);

    const none = buildFeedbackDiagnostics(inputFor(null));
    expect(none.live).toBeNull();
    expect(none.frame).toBeNull();
    expect(none.player).toBeUndefined();
    expect(none.enemies).toEqual([]);
    // Everything that does not need a run is still there.
    expect(none.library.own).toHaveLength(2);
    expect(none.storage.indexedDb).toEqual(['soaptank.runs']);
  });

  test('at most 50 upgrade screens, the last ones, and at most 10 sync passes', () => {
    const upgrades = Array.from({ length: 60 }, (_, level) => ({
      level,
      frame: level,
      offers: [],
      suggested: [],
    }));
    const sync = Array.from({ length: 14 }, (_, at) => ({ at, status: 'done' }));
    const diag = buildFeedbackDiagnostics(inputFor(null, { upgrades, sync: () => sync }));
    expect(DIAGNOSTICS_UPGRADES_MAX).toBe(50);
    expect(diag.upgrades).toHaveLength(50);
    expect(diag.upgrades[0].level).toBe(10);
    expect(diag.upgrades.at(-1)?.level).toBe(59);
    expect(diag.sync.map((pass) => pass.at)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });

  test('a failing part is left out and named, the others stay', () => {
    const boom = () => {
      throw new Error('SENTINEL-message');
    };
    const diag = buildFeedbackDiagnostics(
      inputFor(runningWorld(), { events: boom, storage: boom, renderer: boom, sync: boom }),
    );
    expect(diag.omitted?.sort()).toEqual(['events', 'renderer', 'storage', 'sync']);
    expect(diag.events).toEqual([]);
    expect(diag.storage.local).toEqual([]);
    expect(diag.renderer).toEqual({});
    expect(diag.live && 'checkpoint' in diag.live).toBe(true);
    expect(diag.library.own).toHaveLength(2);
    // Names only: no message text.
    expect(JSON.stringify(diag)).not.toContain('SENTINEL-message');
  });

  test('a World that cannot be read fails only its parts', () => {
    const world = runningWorld();
    Object.defineProperty(world, 'player', {
      get() {
        throw new Error('broken');
      },
    });
    const diag = buildFeedbackDiagnostics(inputFor(world));
    expect(diag.omitted).toContain('world');
    expect(diag.format).toBe(1);
    expect(diag.library.own).toHaveLength(2);
  });
});

describe('the World is not changed', () => {
  test('a running World: fingerprint and every random state word are as before', () => {
    const world = runningWorld();
    const before = [fingerprint(world), rngWords(world), JSON.stringify(captureCheckpoint(world))];
    buildFeedbackDiagnostics(inputFor(world));
    buildFeedbackDiagnostics(inputFor(world));
    expect([fingerprint(world), rngWords(world), JSON.stringify(captureCheckpoint(world))]).toEqual(
      before,
    );
  });

  test('a World in upgrade mode: the offers, the suggestions and the random states are as before', () => {
    const world = upgradeWorld();
    const before = [fingerprint(world), rngWords(world), world.offers, world.suggested];
    buildFeedbackDiagnostics(inputFor(world));
    expect([fingerprint(world), rngWords(world), world.offers, world.suggested]).toEqual(before);
    expect(world.mode).toBe('upgrade');
  });

  test('the same World goes on as one that was never reported', () => {
    const reported = runningWorld(20);
    const control = runningWorld(20);
    buildFeedbackDiagnostics(inputFor(reported));
    for (let i = 0; i < 40; i++) {
      reported.step(emptyInput());
      control.step(emptyInput());
    }
    expect(fingerprint(reported)).toBe(fingerprint(control));
    expect(rngWords(reported)).toEqual(rngWords(control));
  });
});

describe('the size trimming', () => {
  function bulky(): FeedbackDiagnostics {
    const diag = buildFeedbackDiagnostics(inputFor(runningWorld()));
    diag.performance.frameMs = Array.from({ length: 600 }, () => 16.7);
    diag.events = Array.from({ length: 300 }, (_, t) => ({ t, kind: 'screen' }));
    return diag;
  }

  test('the parts go in the order: frame times, events, live checkpoint, enemies', async () => {
    expect(DIAGNOSTICS_TRIMS.map((trim) => trim.name)).toEqual([
      'performance.frameMs',
      'events',
      'live.checkpoint',
      'enemies',
    ]);
    const diag = bulky();
    // Always too large: every trim is applied, in order.
    const all = await trimDiagnostics(diag, () => true);
    expect(all.fits).toBe(false);
    expect(all.diagnostics.trimmed).toEqual([
      'performance.frameMs',
      'events',
      'live.checkpoint',
      'enemies',
    ]);
    expect(all.diagnostics.performance.frameMs).toEqual([]);
    expect(all.diagnostics.events).toEqual([]);
    expect(all.diagnostics.live).toBeNull();
    expect(all.diagnostics.enemies).toEqual([]);
    expect(all.diagnostics.allies).toEqual([]);
    // The rest stays.
    expect(all.diagnostics.library.own).toHaveLength(2);
    expect(all.diagnostics.player).toBeDefined();
    // The input is not changed.
    expect(diag.events).toHaveLength(300);
  });

  test('it stops as soon as the file fits', async () => {
    const diag = bulky();
    const limit = JSON.stringify(diag).length - 1;
    const first = await trimDiagnostics(diag, (json) => json.length > limit);
    expect(first.fits).toBe(true);
    expect(first.diagnostics.trimmed).toEqual(['performance.frameMs']);
    expect(first.diagnostics.events).toHaveLength(300);

    const withoutFrames = JSON.stringify({ ...diag, performance: { frameMs: [] } }).length;
    const second = await trimDiagnostics(diag, (json) => json.length >= withoutFrames);
    expect(second.diagnostics.trimmed).toEqual(['performance.frameMs', 'events']);
    expect(second.diagnostics.live).not.toBeNull();
  });

  test('a refusal stays, and an untrimmed file says nothing was trimmed', async () => {
    const refused = buildFeedbackDiagnostics(inputFor(upgradeWorld()));
    const done = await trimDiagnostics(refused, () => true);
    expect(done.diagnostics.live).toEqual({ refused: 'upgrade' });
    const fits = await trimDiagnostics(bulky(), () => false);
    expect(fits.fits).toBe(true);
    expect(fits.diagnostics.trimmed).toBeUndefined();
  });
});

describe('privacy', () => {
  test('no account id, handle, email, token, author or publisher reaches the details or the file', () => {
    const world = upgradeWorld();
    const subs = [subscription('s1'), subscription('s2', { pack: '2026-12-14' })];
    const own = [ownAvatar, { ...ownEnemy, author: AUTHOR }];
    const held = { own, subscriptions: subs };
    const details = buildFeedbackDetails({
      build: { version: '1' },
      tank: feedbackTank(world, held),
      run: feedbackRunExtras(world),
      library: summarizeLibrary({
        own,
        subscriptions: subs,
        subscribedDesigns: [],
        subscribedEnemies: [],
        enemySources: world.enemySources,
        favorites: [],
        avatarLibrary: world.avatarLibrary,
        roster: world.roster.units,
      }),
      upgrade: feedbackUpgradeOpened(world, held),
      app: { online: true, collectErrors: ['library'] },
    });
    const diag = buildFeedbackDiagnostics(
      inputFor(world, {
        own,
        subscriptions: subs,
        events: () => [
          { t: 1, kind: 'login', detail: EMAIL },
          { t: 2, kind: 'sync', detail: `account ${ACCOUNT_ID}` },
          { t: 3, kind: 'sync', detail: `by ${HANDLE}` },
          { t: 4, kind: 'turnstile', detail: TOKEN },
          { t: 5, kind: `kind-${ACCOUNT_ID}` },
          { t: 6, kind: 'screen', detail: 'game/-' },
        ],
        storage: () => ({
          local: [
            { key: 'soaptank.profile.v1', bytes: 10 },
            { key: `soaptank.${ACCOUNT_ID}`, bytes: 20 },
            { key: `soaptank.${EMAIL}`, bytes: 30 },
            { key: `soaptank.${TOKEN}`, bytes: 40 },
            { key: `${HANDLE}-other-app`, bytes: 50 },
            { key: `${TOKEN}-other-app`, bytes: 60 },
          ],
          session: [{ key: `${EMAIL}`, bytes: 70 }],
          caches: [`cache-${ACCOUNT_ID}`],
          indexedDb: ['soaptank.runs'],
        }),
        protect: [ACCOUNT_ID, HANDLE, TOKEN, PROFILE_ID],
      }),
    );
    const detailsJson = JSON.stringify(details);
    const diagJson = JSON.stringify(diag);
    for (const sentinel of SENTINELS) {
      expect(detailsJson).not.toContain(sentinel);
      expect(diagJson).not.toContain(sentinel);
    }
    for (const word of ['"author"', '"handle"', 'publisher']) {
      expect(detailsJson).not.toContain(word);
      expect(diagJson).not.toContain(word);
    }
    // Only the game's exact key names are named; every other key is counted.
    expect(diag.storage.otherKeys).toBe(6);
    expect(diag.storage.otherBytes).toBe(20 + 30 + 40 + 50 + 60 + 70);
    expect(diag.storage.local.map((entry) => entry.key)).toEqual(['soaptank.profile.v1']);
    expect(diag.events.map((event) => event.detail)).toEqual([
      REDACTED,
      REDACTED,
      REDACTED,
      REDACTED,
      undefined,
      'game/-',
    ]);
    expect(diag.events[4].kind).toBe(REDACTED);
    // A cache that is not the game's is counted, never named, so nothing of its name is kept.
    expect(diag.storage.caches).toEqual([]);
    expect(diag.storage.otherCaches).toBe(1);
  });

  test('a live checkpoint holds no author at any depth', () => {
    const world = runningWorld();
    expect(JSON.stringify(captureCheckpoint(world))).toContain(AUTHOR);
    const diag = buildFeedbackDiagnostics(inputFor(world));
    expect(JSON.stringify(diag)).not.toContain(AUTHOR);
  });
});

describe('storage names', () => {
  // Every key the game writes, taken from the code that writes it: a new key must be added to the
  // allowlist (`KNOWN_STORAGE_KEYS`) or this fails.
  const written = [
    BASE_KEY,
    SELECTED_KEY,
    ...Array.from({ length: SLOT_COUNT }, (_, i) => slotKey(i + 1)),
    ...Array.from({ length: SLOT_COUNT }, (_, i) => editorDraftsKey(i + 1)),
    UPDATE_DIALOG_KEY,
    USE_REPORT_KEY,
    SYNC_KEY,
    SUB_SYNC_KEY,
    WORKSHOP_TIER_KEY,
    EDITOR_ANIMATION_KEY,
    ARENA_OPPONENT_KEY,
    PACKS_SEEN_KEY,
    HINT_KEY,
    STARTED_KEY,
  ];

  test('each key the game writes is on the allowlist', () => {
    for (const key of written) expect(isKnownStorageKey(key)).toBe(true);
  });

  test('exactly the real profile and draft names are named', () => {
    expect(isKnownStorageKey('soaptank.profile.v1.one')).toBe(true);
    for (const slot of [2, 3, 4, 5, 6])
      expect(isKnownStorageKey(`soaptank.profile.v1.${slot}`)).toBe(true);
    for (const slot of [1, 2, 3, 4, 5, 6])
      expect(isKnownStorageKey(`soaptank.editor-drafts.v1.${slot}`)).toBe(true);
    // Keys that cannot exist are only counted: no slot 0, 1 (that is the bare key), 7 or 99.
    for (const key of [
      'soaptank.profile.v1.0',
      'soaptank.profile.v1.1',
      'soaptank.profile.v1.7',
      'soaptank.profile.v1.99',
      'soaptank.profile.v1.one2',
      'soaptank.editor-drafts.v1.0',
      'soaptank.editor-drafts.v1.7',
      'soaptank.editor-drafts.v1.99',
    ])
      expect(isKnownStorageKey(key)).toBe(false);
  });

  test('the database the run store opens is on the allowlist', () => {
    expect(KNOWN_DATABASES).toEqual([RUN_DATABASE]);
  });

  test('the cache name the service worker makes is on the allowlist', () => {
    // `soaptank-` and the build's version, 16 hex digits (src/app/sw.js/route.ts).
    expect(KNOWN_CACHE_NAME.test('soaptank-' + 'a1b2c3d4e5f60789')).toBe(true);
  });

  test('a name that only starts like the game is counted, not named', () => {
    const odd = ['soaptank-secret-token', 'soaptank.profile.v1.evil@x', 'soaptank.foo'];
    const diag = buildFeedbackDiagnostics(
      inputFor(null, {
        storage: () => ({
          local: odd.map((key) => ({ key, bytes: 10 })),
          session: [{ key: 'soaptank.profile.v1.7x', bytes: 5 }],
          caches: ['soaptank-secret-token', 'soaptank-0123456789abcdefg'],
          indexedDb: ['soaptank-secret-token', 'soaptank.runs.evil'],
        }),
      }),
    );
    expect(diag.storage.local).toEqual([]);
    expect(diag.storage.session).toEqual([]);
    expect(diag.storage.otherKeys).toBe(4);
    expect(diag.storage.otherBytes).toBe(35);
    expect(diag.storage.caches).toEqual([]);
    expect(diag.storage.otherCaches).toBe(2);
    expect(diag.storage.indexedDb).toEqual([]);
    expect(diag.storage.otherDatabases).toBe(2);
    expect(JSON.stringify(diag.storage)).not.toContain('secret');
  });
});
