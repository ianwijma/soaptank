import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { World, emptyInput } from '../src/game/simulation/world';
import { movementFrom } from '../src/game/core/movement';

// The list in docs/world-state.md, as data. A World that gains or loses an own field fails the
// first test until this list and the document both say where the field belongs. The kinds are
// defined in the document. Nothing here decides how a run is saved: that is workstream C.
type Kind = 'plain' | 'graph' | 'transient' | 'index' | 'hook' | 'timer' | 'instance' | 'drawing';

const INVENTORY: Record<string, Kind> = {
  // plain
  hitSoundTimer: 'plain',
  mapPosition: 'plain',
  previousMapPosition: 'plain',
  mapMode: 'plain',
  progression: 'plain',
  growth: 'plain',
  cameFrom: 'plain',
  offers: 'plain',
  suggested: 'plain',
  favoriteTanks: 'plain',
  editMenu: 'plain',
  stats: 'plain',
  achievements: 'plain',
  bossTriggered: 'plain',
  bossDefeated: 'plain',
  bossesBeaten: 'plain',
  fallenBossId: 'plain',
  secondaryCounter: 'plain',
  uid: 'plain',
  pinataCount: 'plain',
  backgroundActive: 'plain',
  localTanks: 'plain',
  enemySources: 'plain',
  avatarLibrary: 'plain',
  secondaryHelpSeen: 'plain',
  arena: 'plain',
  journey: 'plain',
  testRun: 'plain',
  arenaSites: 'plain',
  waveArena: 'instance',
  invulnerable: 'plain',
  enemyFire: 'plain',
  devTools: 'plain',
  cheatsUsed: 'plain',
  devInvisible: 'plain',
  devUnlockAll: 'plain',
  // graph
  player: 'graph',
  practiceTarget: 'graph',
  currentField: 'graph',
  orphaned: 'graph',
  fields: 'graph',
  connections: 'graph',
  transit: 'graph',
  collapse: 'graph',
  // transient
  fieldContext: 'transient',
  events: 'transient',
  pendingCommands: 'transient',
  lastStepCommands: 'transient',
  lastFrameKind: 'transient',
  stepping: 'transient',
  deferredCommands: 'transient',
  // index
  runtimes: 'index',
  callbackFields: 'index',
  projectileParents: 'index',
  // hook
  onProgression: 'hook',
  onAchievement: 'hook',
  onCameraMove: 'hook',
  onSecondaryHelp: 'hook',
  onUpgradeMenuOpen: 'hook',
  onWinScreenOpen: 'hook',
  onBackgroundChange: 'hook',
  hitTest: 'hook',
  displayWidth: 'hook',
  protectionRadius: 'hook',
  projectileWidth: 'hook',
  hitPart: 'hook',
  targetLocks: 'hook',
  // timer
  stepTimers: 'timer',
  // instance
  flow: 'instance',
  shake: 'instance',
  rng: 'instance',
  pinataRng: 'instance',
  suggestRng: 'instance',
  roster: 'instance',
  partUnlocks: 'instance',
  cache: 'instance',
  poseStore: 'instance',
  actorArtwork: 'instance',
  effectEngine: 'instance',
  pickupDisplays: 'instance',
  fieldDisplays: 'instance',
  worldDisplays: 'instance',
  actorParents: 'instance',
  projectileTimelines: 'instance',
  fieldVisit: 'instance',
  // drawing
  hud: 'drawing',
  tacticalHud: 'drawing',
  editSlider: 'drawing',
  revision: 'drawing',
  viewZoom: 'drawing',
  viewArea: 'drawing',
  mapHovered: 'drawing',
  mainEffects: 'drawing',
  shotCharges: 'drawing',
  profileClass: 'drawing',
  visualRng: 'drawing',
  fxEnabled: 'drawing',
  fx: 'transient',
  fxThisStep: 'transient',
  saveDue: 'drawing',
};

const DOC = `${import.meta.dir}/../docs/world-state.md`;
const doc = readFileSync(DOC, 'utf8');

// Reads the World's own fields without going through the types: most are private.
const fieldsOf = (world: World) => world as unknown as Record<string, unknown>;

/** Why a value is not plain data, or null. Plain: primitives, arrays, plain objects, Map, Set. */
function notPlain(value: unknown, path: string, seen = new Set<unknown>()): string | null {
  if (typeof value === 'function') return `${path} is a function`;
  if (typeof value === 'symbol' || typeof value === 'bigint') return `${path} is a ${typeof value}`;
  if (value === null || typeof value !== 'object') return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (value instanceof Map) {
    for (const [key, item] of value) {
      const reason =
        notPlain(key, `${path}.<key>`, seen) ?? notPlain(item, `${path}.<${key}>`, seen);
      if (reason) return reason;
    }
    return null;
  }
  if (value instanceof Set) {
    for (const item of value) {
      const reason = notPlain(item, `${path}.<item>`, seen);
      if (reason) return reason;
    }
    return null;
  }
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null)
    return `${path} is a ${prototype.constructor?.name ?? 'class'} instance`;
  for (const [key, item] of Object.entries(value)) {
    const reason = notPlain(item, `${path}.${key}`, seen);
    if (reason) return reason;
  }
  return null;
}

// A fresh world, and one that has played long enough to fill the lists a run grows.
function worlds(): World[] {
  const played = new World([], [], 1);
  for (let i = 0; i < 120; i++)
    played.step({ ...emptyInput(), ...movementFrom({ right: i < 60 }), fire: true });
  return [new World([], [], 1), played];
}

describe('world state inventory', () => {
  test('every own field of World is in the inventory, and nothing else', () => {
    const actual = Object.keys(new World([], [], 1)).sort();
    const listed = Object.keys(INVENTORY).sort();
    const missing = actual.filter((name) => !listed.includes(name));
    const extra = listed.filter((name) => !actual.includes(name));
    const message = `World's own fields changed. Missing from the list: [${missing.join(', ')}]. Not on World any more: [${extra.join(', ')}]. Update INVENTORY in tests/world-state.test.ts and the table in docs/world-state.md.`;
    expect({ message, missing, extra }).toEqual({ message, missing: [], extra: [] });
  });

  test('every hook is a function, or an object of functions', () => {
    const world = fieldsOf(new World([], [], 1));
    for (const [name, kind] of Object.entries(INVENTORY)) {
      if (kind !== 'hook') continue;
      const value = world[name];
      if (typeof value === 'function') continue;
      // `targetLocks` is the one object: a controller with `cycle` and `clear`.
      expect(typeof value, `${name} is neither a function nor an object`).toBe('object');
      const members = Object.values(value as object);
      expect(members.length, `${name} has no members`).toBeGreaterThan(0);
      for (const member of members) expect(typeof member, `a member of ${name}`).toBe('function');
    }
  });

  test('every plain field holds only plain data', () => {
    for (const world of worlds()) {
      for (const [name, kind] of Object.entries(INVENTORY)) {
        if (kind !== 'plain') continue;
        const reason = notPlain(fieldsOf(world)[name], name);
        expect(
          reason,
          `${name} is listed as plain: ${reason}. Change its kind in the test and in docs/world-state.md.`,
        ).toBeNull();
      }
    }
  });

  test('a step timer entry carries a function tick', () => {
    const world = new World([], [], 1);
    const timers = () =>
      (fieldsOf(world).stepTimers as { timers: Record<string, unknown>[] }).timers;
    expect(timers()).toHaveLength(0);
    world.startRocketTimer(world.player, { part: world.player.design.parts[0] } as never);
    expect(timers()).toHaveLength(1);
    const entry = timers()[0];
    expect(Object.keys(entry).sort()).toEqual(
      ['count', 'index', 'interval', 'owner', 'tick', 'wait'].sort(),
    );
    expect(typeof entry.tick).toBe('function');
    expect(typeof entry.owner).toBe('number');
  });

  test('the document lists each field once, with the kind the test gives it', () => {
    const start = doc.indexOf("## World's own fields");
    expect(start, 'docs/world-state.md has no section "World\'s own fields"').toBeGreaterThan(-1);
    const next = doc.indexOf('\n## ', start + 1);
    const section = doc.slice(start, next < 0 ? undefined : next);
    const rows = [...section.matchAll(/^\| `(\w+)` \| (\w+) \|/gm)].map((row) => [row[1], row[2]]);
    const seen = new Map<string, string[]>();
    for (const [name, kind] of rows) seen.set(name, [...(seen.get(name) ?? []), kind]);
    for (const [name, kind] of Object.entries(INVENTORY)) {
      expect(
        seen.get(name),
        `docs/world-state.md has no table row for \`${name}\`, or has two`,
      ).toEqual([kind]);
    }
    for (const name of seen.keys())
      expect(
        INVENTORY,
        `docs/world-state.md lists \`${name}\`, which is not an own field`,
      ).toHaveProperty(name);
  });
});
