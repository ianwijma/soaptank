import type { Field, GunState, Stats, Status, Tank, TankDesign, Vec } from '../core/types';
import type { SourceMix } from '../core/enemy-sources';
import { isRemixMark } from '../core/remix-mark';
import { STAT_FORMULA_VERSION } from './tank-stats';
import { BAY_PARTS } from './ally-bays';
import type { FieldConnection, World } from './world';

/** The version of the checkpoint's own shape. Only a change of it makes a save no longer match. */
export const CHECKPOINT_VERSION = 2;

/** The clocks of one of an enemy's or ally's parts. Its targets and shots are not held. */
export interface CheckpointGun {
  /** The key of the part in the design. */
  key: string;
  counter: number;
  burst: number;
  burstTimer: number;
  rotatingCycle?: { remaining: number; active: boolean };
  suppressionCycle?: { delay: number; spacing: number };
  phasing?: { counter: number };
  /** Calls left before this spike can touch the player again. */
  spikeCooldown?: number;
  /** The tank this part launches, picked when its owner was made. */
  spawnDesign?: TankDesign;
}

/** A surviving enemy or ally. The boss is the one with `boss` set. */
export interface CheckpointNpc extends Vec {
  rotation: number;
  design: TankDesign;
  boss: boolean;
  /** Present and true for the piñata; its `reward` is the one it was spawned with. */
  pinata?: boolean;
  /**
   * Decision 186, enemy ally bays: `bayId` is the tank's uid when it carries a bay, `bayOwner` the
   * saved `bayId` of the tank that spawned this minion. New uids are given on restore, so the two
   * are matched then. Absent in older saves.
   */
  bayId?: number;
  bayOwner?: number;
  /** The Hive Mother only: the escort rings it has called. Present when above 0. */
  escortRings?: number;
  life: number;
  maxLife: number;
  reward: number;
  /** The bubbles it has lost to damage, and the damage not yet taken from one. */
  hiddenParts: string[];
  removedParts: string[];
  degradation: Tank['degradation'];
  /** Infection lasts until the tank is gone, so it is a flag; the others are frames left. */
  status: Record<Exclude<Status, 'infect'>, number> & { infected: boolean };
  infectCounter: number;
  forcefield: { strength: number; ready: boolean; counter: number };
  /** How visible a phasing tank is at the moment. */
  alpha: number;
  guns: CheckpointGun[];
}

/** A visited field as the map knows it, and the enemies it keeps. */
export type CheckpointField = Omit<Required<Field>, 'enemies'> & {
  /**
   * What the player finds in this field: its live enemies for the field they are in, else the
   * field cache's entry. Null for a field that keeps none, where a new wave is rolled.
   */
  kept: { scale: number; destroyed: boolean; enemies: CheckpointNpc[] } | null;
};

/**
 * A run as plain data (plan, workstream C): a copy that shares nothing with the live `World`.
 * Shots in flight and running effects are never part of it, and neither are links to them.
 */
export interface Checkpoint {
  version: number;
  /** The `STAT_FORMULA_VERSION` the run's numbers were calculated with. */
  statFormulaVersion: number;
  /** The state of the rules' random generator. */
  rng: number;
  /** The state of the piñata's own random generator; a save without it starts it from the seed. */
  pinataRng?: number;
  /** The state of the upgrade screen's suggestion generator; a save without it starts from the seed. */
  suggestRng?: number;
  /** The map cells (`col,row`) of wave arenas that were left unfinished: met again, they start over. */
  arenaSites?: string[];
  level: number;
  /** The player's tank of every level the run has had one for. */
  history: TankDesign[];
  /**
   * The player's tank, with its place in the field it is in and the way it faces. Its status
   * effects, cooldowns, forcefield and shields are not held: it starts fresh.
   */
  tank: Vec & { rotation: number; design: TankDesign; life: number };
  /** The player's surviving allies. They are all in the field the player is in. */
  allies: CheckpointNpc[];
  growth: number;
  unlockedParts: number[];
  /** The player's saved avatars the run draws its upgrade offers from. */
  avatarLibrary: TankDesign[];
  stats: Stats;
  map: {
    /** The field the player is in. */
    position: { col: number; row: number };
    cameFrom: { col: number; row: number } | null;
    fields: CheckpointField[];
    connections: FieldConnection[];
    /** The visit to the field the player is in: a completed one is not counted again. */
    visit: { starting: boolean; completed: boolean };
    /**
     * Enemies of that field that are destroyed but still wait for their removal, which is where
     * the statistics count them by their kind. Their roster identities.
     */
    uncounted: string[];
  };
  boss: {
    triggered: boolean;
    /** The first boss is beaten. */
    defeated: boolean;
    /** The ids of the bosses beaten in this run. */
    beaten: string[];
    /** The boss that has fallen in the field being completed, until the field's last enemy goes. */
    fallen?: string;
  };
  enemySources: {
    localTanks: TankDesign[];
    /**
     * The run's mix and the community sources switched on for it. A save from before sources
     * existed has neither: its mix was mixed with the player's tanks, if it had any.
     */
    mix?: SourceMix;
    sources?: string[];
    /** The tanks picked for the run's waves, and how far the roster has moved on. */
    roster: {
      units: { key: string; tanks: TankDesign[] }[];
      stage: number;
      traversed: number;
      tenLoaded: boolean;
    };
  };
}

/**
 * A design as plain JSON data: the fields of `TankDesign` and of its parts, copied one by one. A
 * design the run was given can carry more than that, and that is left behind.
 */
function copyDesign(design: TankDesign): TankDesign {
  return {
    ...(typeof design.sourceCode === 'string' && { sourceCode: design.sourceCode }),
    // The kept mark (decisions 208, 210) goes with the tank a resumed run edits, so a save from the
    // in-run editor still has its maker and its kept build.
    ...(typeof design.keptFrom?.maker === 'string' &&
      typeof design.keptFrom.build === 'string' && {
        keptFrom: { maker: design.keptFrom.maker, build: design.keptFrom.build },
      }),
    // The remix mark (decision 84) also goes with the tank, so a save from the in-run editor keeps it.
    ...(isRemixMark(design.remixOf) && { remixOf: { ...design.remixOf } }),
    id: design.id,
    name: design.name,
    author: design.author,
    avatar: design.avatar,
    classId: design.classId,
    life: design.life,
    reward: design.reward,
    speed: design.speed,
    // Profile validation checks neither this nor a part's `twin`, so anything else than a finite
    // number or a string link is replaced.
    difficulty: Number.isFinite(design.difficulty) ? design.difficulty : 0,
    parts: design.parts.map((part) => ({
      key: part.key,
      type: part.type,
      twin: typeof part.twin === 'string' ? part.twin : '',
      x: part.x,
      y: part.y,
      rotation: part.rotation,
      scale: part.scale,
      radius: part.radius,
      ...(typeof part.hit === 'number' && { hit: part.hit }),
    })),
  };
}

const copyCell = ({ col, row }: { col: number; row: number }) => ({ col, row });

function copyGun(gun: GunState, player: Tank): CheckpointGun {
  const spike = gun.spikeContacts?.find((contact) => contact.target === player);
  return {
    key: gun.part.key,
    counter: gun.counter,
    burst: gun.burst,
    burstTimer: gun.burstTimer,
    ...(gun.rotatingCycle && { rotatingCycle: { ...gun.rotatingCycle } }),
    ...(gun.suppressionCycle && { suppressionCycle: { ...gun.suppressionCycle } }),
    ...(gun.phasing && { phasing: { counter: gun.phasing.counter } }),
    ...(spike && { spikeCooldown: spike.remaining }),
    ...(gun.spawnDesign && { spawnDesign: copyDesign(gun.spawnDesign) }),
  };
}

/** `place` is where the tank stands: a cached field keeps it apart from the tank. */
function copyNpc(tank: Tank, place: Vec & { rotation: number }, player: Tank): CheckpointNpc {
  const { stun, jam, sticky, ink, weaken, infect } = tank.status;
  return {
    x: place.x,
    y: place.y,
    rotation: place.rotation,
    design: copyDesign(tank.design),
    boss: tank.boss,
    ...(tank.pinata && { pinata: true }),
    ...(tank.bayOwner !== undefined && { bayOwner: tank.bayOwner }),
    ...(tank.guns.some((gun) => BAY_PARTS.includes(gun.part.type)) && { bayId: tank.uid }),
    ...(tank.escortRings && { escortRings: tank.escortRings }),
    life: tank.life,
    maxLife: tank.maxLife,
    reward: tank.reward,
    hiddenParts: [...tank.hiddenParts],
    removedParts: [...tank.removedParts],
    degradation: { ...tank.degradation },
    status: { stun, jam, sticky, ink, weaken, infected: infect > 0 },
    infectCounter: tank.infectCounter,
    forcefield: {
      strength: tank.forcefield,
      ready: tank.forcefieldReady,
      counter: tank.forcefieldCounter,
    },
    alpha: tank.alpha,
    guns: tank.guns.map((gun) => copyGun(gun, player)),
  };
}

function keptField(world: World, field: Field): CheckpointField['kept'] {
  const live = field === world.currentWrapper;
  const stored = live ? undefined : world.cache.get(field.col, field.row);
  if (!live && !stored) return null;
  const entries = stored
    ? stored.enemies
    : field.enemies.map((tank) => ({ tank, x: tank.x, y: tank.y, rotation: tank.rotation }));
  return {
    scale: (stored ?? field).scale,
    destroyed: (stored ?? field).destroyed === true,
    enemies: entries
      .filter(({ tank }) => !tank.dead)
      .map((entry) => copyNpc(entry.tank, entry, world.player)),
  };
}

/** Why the run cannot be captured at this moment. */
export type CaptureRefusal = 'arena' | 'test-run' | 'wave-arena' | 'crossing' | 'upgrade' | 'death';

/**
 * Whether the run is out of ordinary play in one of the ways that postpone a save (plan,
 * workstream C): null when it can be captured now. During a crossing the next field is already
 * rolled while the current field and its visit change on arrival; the upgrade screen has no tank
 * for the new level yet; and a tank without health is still to be downgraded.
 */
export function captureRefusal(world: World): CaptureRefusal | null {
  // The test arena is no run: it is never saved.
  if (world.arena) return 'arena';
  // A run of the photoreal test is never saved.
  if (world.testRun) return 'test-run';
  // Nothing is saved inside a wave arena (decision 35): a reload resumes before it.
  if (world.insideWaveArena) return 'wave-arena';
  // A pause can interrupt a crossing, so the crossing itself is asked for, not the mode.
  if (world.transit) return 'crossing';
  if (world.mode === 'upgrade') return 'upgrade';
  if (world.player.life <= 0) return 'death';
  return null;
}

export type CaptureResult =
  { safe: true; checkpoint: Checkpoint } | { safe: false; reason: CaptureRefusal };

/**
 * Reads the run into a checkpoint and changes nothing, or says why it cannot be read now. When a
 * save is taken, and trying again after a refusal, is not decided here.
 */
export function captureCheckpoint(world: World): CaptureResult {
  const reason = captureRefusal(world);
  return reason ? { safe: false, reason } : { safe: true, checkpoint: readRun(world) };
}

function readRun(world: World): Checkpoint {
  const { rng, unlockedParts } = world.keptDraws;
  const { player, currentWrapper } = world;
  const roster = world.roster.snapshot();
  // A boss destroyed on this very frame is still a queued removal: its id is not in
  // `fallenBossId` yet, and the tank is not captured, so the id is kept from the queue here.
  const fallen =
    world.fallenBossId ??
    world
      .runtimeFor(currentWrapper)
      .enemyRemovals.find((tank) => tank.boss && currentWrapper.enemies.includes(tank))?.design
      .id ??
    null;
  return {
    version: CHECKPOINT_VERSION,
    statFormulaVersion: STAT_FORMULA_VERSION,
    rng,
    pinataRng: world.pinataRng.state,
    suggestRng: world.suggestRng.state,
    arenaSites: [...world.arenaSites],
    level: world.progression.level,
    history: world.progression.history.map(copyDesign),
    tank: {
      x: player.x,
      y: player.y,
      rotation: player.rotation,
      design: copyDesign(player.design),
      life: player.life,
    },
    allies: world
      .runtimeFor(currentWrapper)
      .allies.filter((ally) => !ally.dead)
      .map((ally) => copyNpc(ally, ally, player)),
    growth: world.growth,
    unlockedParts: [...unlockedParts],
    avatarLibrary: world.avatarLibrary.map(copyDesign),
    stats: { ...world.stats },
    map: {
      position: copyCell(world.mapPosition),
      cameFrom: world.cameFrom && copyCell(world.cameFrom),
      fields: [...world.fields.values()].map((field) => ({
        col: field.col,
        row: field.row,
        scale: field.scale,
        cleared: field.cleared,
        boss: field.boss,
        tutorial: field.tutorial,
        destroyed: field.destroyed === true,
        kept: keptField(world, field),
      })),
      connections: [...world.connections.values()].map(({ from, to }) => ({
        from: copyCell(from),
        to: copyCell(to),
      })),
      visit: {
        starting: world.fieldVisit.starting,
        completed: world.fieldVisit.completed,
      },
      uncounted: world
        .runtimeFor(currentWrapper)
        .enemyRemovals.filter((tank) => currentWrapper.enemies.includes(tank))
        .map((tank) => tank.rosterIdentity),
    },
    boss: {
      triggered: world.bossTriggered,
      defeated: world.bossDefeated,
      beaten: [...world.bossesBeaten],
      ...(fallen !== null && { fallen }),
    },
    enemySources: {
      localTanks: world.localTanks.map(copyDesign),
      mix: world.enemySources.mix,
      sources: [...world.enemySources.sources],
      roster: {
        ...roster,
        units: roster.units.map(({ key, tanks }) => ({ key, tanks: tanks.map(copyDesign) })),
      },
    },
  };
}
