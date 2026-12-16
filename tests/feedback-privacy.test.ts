import { describe, expect, test } from 'bun:test';
import { buildFeedbackDetails } from '../src/game/core/feedback-details';
import { identityHash, safeLiveState } from '../src/game/core/feedback-checkpoint';
import {
  buildFeedbackDiagnostics,
  type DiagnosticsInput,
} from '../src/game/core/feedback-diagnostics';
import { summarizeLibrary } from '../src/game/core/feedback-library';
import {
  feedbackRunExtras,
  feedbackTank,
  feedbackUpgradeOpened,
} from '../src/game/core/feedback-world';
import {
  LIBRARY_SOURCE,
  SUBSCRIBED_SOURCE,
  WEEKLY_PACK_SOURCE,
} from '../src/game/core/enemy-sources';
import type { Subscription } from '../src/game/core/subscriptions';
import { tankRosterIdentity } from '../src/game/core/tank-identity';
import type { TankDesign } from '../src/game/core/types';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { World, emptyInput } from '../src/game/simulation/world';
import { createFeedbackLog } from '../src/game/services/feedback-log';

/** A name that must never reach a report. It sits in every place a person's name can be held. */
const S = 'SENTINEL_AUTHOR_9f3';

// A JSON design: no source code, so its roster identity is a JSON text that holds the author.
const jsonEnemy: TankDesign = { ...ENEMIES[0], id: 'J1', name: 'Json enemy', author: S };
delete jsonEnemy.sourceCode;
// A tank kept from a removed workshop tank: the author is its maker (decision 208).
const keptTank: TankDesign = {
  ...ENEMIES[1],
  id: 'K1',
  name: 'Kept tank',
  author: S,
  keptFrom: { maker: S, build: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' },
};
// A subscribed workshop tank in the run's pool, and a tank with an older, not-a-build code.
const workshopTank: TankDesign = { ...ENEMIES[2], id: 'workshop:s1', name: 'Tank s1', author: S };
delete workshopTank.sourceCode;
const legacyTank: TankDesign = {
  ...ENEMIES[3],
  id: 'G1',
  name: 'Legacy tank',
  author: S,
  sourceCode: `older-code-${S}`,
};
const ownAvatar: TankDesign = { ...STARTER, id: 'L1', name: 'First Tank', author: S, avatar: true };
const keptAvatar: TankDesign = {
  ...ownAvatar,
  id: 'L2',
  name: 'Kept avatar',
  keptFrom: { maker: S, build: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' },
};

const subscriptions: Subscription[] = [
  {
    id: 's1',
    version: 1,
    code: 'not-a-code',
    name: 'Tank s1',
    handle: S,
    publisherId: S,
    latestVersion: 1,
    seenVersion: 1,
    uses: 0,
  },
];
const own = [ownAvatar, keptAvatar, jsonEnemy, keptTank, legacyTank];
const pool = [...own, workshopTank];

function cross(world: World, col: number) {
  world.jump({ x: col, y: 0 });
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
  expect(world.mode).toBe('playing');
}

function makeWorld() {
  const world = new World(
    pool,
    [ownAvatar, keptAvatar],
    5,
    undefined,
    undefined,
    [ownAvatar, keptAvatar],
    undefined,
    false,
    false,
    { mix: 'mixed', sources: [LIBRARY_SOURCE, SUBSCRIBED_SOURCE, WEEKLY_PACK_SOURCE] },
  );
  // Field 0 holds enemies; crossing caches it, so the cached field holds them too.
  world.spawnEnemy(jsonEnemy, { x: 120, y: -80 });
  world.spawnEnemy(keptTank, { x: 140, y: -80 });
  cross(world, 1);
  const live = world.spawnEnemy(jsonEnemy, { x: 100, y: 60 });
  world.spawnEnemy(workshopTank, { x: 80, y: 60 });
  world.spawnAlly(keptTank, { x: -60, y: 40 });
  world.spawnAlly(jsonEnemy, { x: -80, y: 40 });
  world.roster.units.set('sentinel-rule', [jsonEnemy, keptTank]);
  // A destroyed enemy waiting for its removal: its roster identity is in `map.uncounted`.
  world.kill(live);
  return world;
}

function inputFor(world: World, extra: Partial<DiagnosticsInput> = {}): DiagnosticsInput {
  return {
    capturedAt: '2026-12-17T10:00:00.000Z',
    world,
    own,
    subscriptions,
    subscriptionDesign: () => null,
    enemySources: world.enemySources,
    favorites: [],
    avatarLibrary: [ownAvatar, keptAvatar],
    upgrades: [],
    events: () => [],
    frameMs: () => [16.7],
    storage: () => ({ local: [], session: [], caches: [], indexedDb: [] }),
    sync: () => [],
    renderer: () => ({}),
    ...extra,
  };
}

describe('privacy of the diagnostics file and the details blob', () => {
  test('the fixture really holds the sentinel everywhere a person can be named', () => {
    const world = makeWorld();
    const result = captureCheckpoint(world);
    if (!result.safe) throw new Error(result.reason);
    const raw = result.checkpoint;
    // The roster identity of the destroyed JSON enemy carries the author.
    expect(raw.map.uncounted.length).toBeGreaterThan(0);
    expect(raw.map.uncounted.join('')).toContain(S);
    expect(JSON.stringify(raw.history)).toContain(S);
    expect(JSON.stringify(raw.avatarLibrary)).toContain(S);
    expect(JSON.stringify(raw.enemySources.localTanks)).toContain(S);
    expect(JSON.stringify(raw.enemySources.roster.units)).toContain(S);
    expect(JSON.stringify(raw.allies)).toContain(S);
    expect(JSON.stringify(raw.map.fields)).toContain(S);
    expect(JSON.stringify(raw)).toContain('"maker"');
    // The cached field (the one left) and the live one both keep enemies.
    expect(raw.map.fields.filter((field) => field.kept?.enemies.length).length).toBeGreaterThan(1);
  });

  test('no sentinel reaches the blob, the file or the event-log snapshot', () => {
    const world = makeWorld();
    const upgrading = new World(
      pool,
      [ownAvatar, keptAvatar],
      5,
      undefined,
      undefined,
      [ownAvatar, keptAvatar],
      undefined,
      false,
      false,
      { mix: 'mixed', sources: [LIBRARY_SOURCE, SUBSCRIBED_SOURCE] },
    );
    upgrading.growth = upgrading.growthLength;
    upgrading.step(emptyInput());
    expect(upgrading.mode).toBe('upgrade');
    const held = { own, subscriptions };
    const upgradeRecord = feedbackUpgradeOpened(upgrading, held);

    // The event log, as the shell records it: the sentinel is a protected name, and also arrives
    // unprotected in a detail (the file's own redaction knows the names in the library).
    const log = createFeedbackLog();
    log.protect([S]);
    log.record('login', `account ${S}`);
    log.record('upgrade-open', `level 2 offers ${upgradeRecord.offers.map((o) => o.id).join(',')}`);
    const snapshot = log.snapshot();

    const details = buildFeedbackDetails({
      build: { version: '1' },
      tank: feedbackTank(world, held),
      run: feedbackRunExtras(world),
      library: summarizeLibrary({
        own,
        subscriptions,
        subscribedDesigns: [],
        subscribedEnemies: [],
        enemySources: world.enemySources,
        favorites: [],
        avatarLibrary: world.avatarLibrary,
        roster: world.roster.units,
      }),
      upgrade: upgradeRecord,
      app: { online: true },
    });
    const diagnostics = buildFeedbackDiagnostics(
      inputFor(world, {
        upgrades: [upgradeRecord],
        events: () => [
          ...snapshot,
          { t: 9, kind: 'raw', detail: `by ${S}` },
          { t: 10, kind: `kind-${S}` },
        ],
        storage: () => ({
          local: [{ key: `soaptank.${S}`, bytes: 5 }],
          session: [],
          caches: [`cache-${S}`],
          indexedDb: [],
        }),
      }),
    );
    expect(diagnostics.live && 'checkpoint' in diagnostics.live).toBe(true);
    for (const [name, value] of [
      ['details', details],
      ['diagnostics', diagnostics],
      ['events', snapshot],
    ] as const) {
      const json = JSON.stringify(value);
      expect(json.includes(S), `${name} holds the sentinel`).toBe(false);
      expect(json).not.toContain('"author"');
      expect(json).not.toContain('"maker"');
      expect(json).not.toContain('"handle"');
      expect(json).not.toContain('publisherId');
      expect(json).not.toContain('rosterIdentity');
    }
    // A diagnostics enemy names the tank by its design id alone.
    for (const enemy of diagnostics.enemies) expect('roster' in enemy).toBe(false);
  });

  test('a roster identity becomes the tank id, else a hash, never its text', () => {
    const world = makeWorld();
    const result = captureCheckpoint(world);
    if (!result.safe) throw new Error(result.reason);
    const identity = tankRosterIdentity(jsonEnemy);
    expect(identity).toContain(S);
    const unknown = `{"someone":"${S}"}`;
    const safe = safeLiveState({
      ...result.checkpoint,
      map: { ...result.checkpoint.map, uncounted: [identity, unknown] },
    });
    expect(safe.map.uncounted).toEqual([{ id: 'J1' }, { identityHash: identityHash(unknown) }]);
    expect(identityHash(unknown)).toMatch(/^[0-9a-f]{8}$/);
    expect(JSON.stringify(safe)).not.toContain(S);
  });

  test('a kept tank is only marked, and a code that is not a build code is dropped', () => {
    const world = makeWorld();
    const result = captureCheckpoint(world);
    if (!result.safe) throw new Error(result.reason);
    const safe = safeLiveState(result.checkpoint);
    const kept = safe.avatarLibrary.find((design) => design.id === 'L2');
    expect(kept?.kept).toBe(true);
    expect(kept && 'keptFrom' in kept).toBe(false);
    const legacy = safe.enemySources.localTanks.find((design) => design.id === 'G1');
    expect(legacy).toBeDefined();
    expect(legacy && 'sourceCode' in legacy).toBe(false);
    // A built-in build code stays: it holds the build and nothing else.
    expect(safe.enemySources.roster.units.length).toBeGreaterThan(0);
    const builtIn = safe.history.concat(safe.avatarLibrary).find((design) => design.sourceCode);
    expect(builtIn?.sourceCode).toMatch(/^ST2\./);
  });

  test('a key the checkpoint gains is not copied until the allowlist names it', () => {
    const world = makeWorld();
    const result = captureCheckpoint(world);
    if (!result.safe) throw new Error(result.reason);
    const checkpoint = structuredClone(result.checkpoint) as unknown as Record<string, any>;
    const mark = { leak: S };
    Object.assign(checkpoint, mark);
    Object.assign(checkpoint.tank, mark);
    Object.assign(checkpoint.tank.design, mark);
    Object.assign(checkpoint.tank.design.parts[0], mark);
    Object.assign(checkpoint.map, mark);
    Object.assign(checkpoint.map.fields[0], mark);
    Object.assign(checkpoint.map.visit, mark);
    Object.assign(checkpoint.boss, mark);
    Object.assign(checkpoint.stats, mark);
    Object.assign(checkpoint.enemySources, mark);
    Object.assign(checkpoint.enemySources.roster, mark);
    Object.assign(checkpoint.enemySources.localTanks[0], mark);
    for (const npc of checkpoint.allies) {
      Object.assign(npc, mark);
      Object.assign(npc.design, mark);
      Object.assign(npc.status, mark);
      Object.assign(npc.guns[0] ?? {}, mark);
    }
    for (const field of checkpoint.map.fields) {
      for (const npc of field.kept?.enemies ?? []) Object.assign(npc, mark);
      if (field.kept) Object.assign(field.kept, mark);
    }
    expect(JSON.stringify(checkpoint)).toContain(S);
    const json = JSON.stringify(safeLiveState(checkpoint as never));
    expect(json).not.toContain(S);
    expect(json).not.toContain('leak');
  });
});
