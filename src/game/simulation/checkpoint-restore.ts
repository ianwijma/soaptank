import { enemySourcesOf } from '../core/enemy-sources';
import { FieldVisit, holdsNoField } from '../core/field-visit';
import type { ProfileClassAllowance } from '../core/profile-class';
import type { Field, Stats, Tank, TankDesign } from '../core/types';
import type { TutorialStage } from '../core/tutorial';
import { ENEMIES } from '../data/catalog';
import { CHECKPOINT_VERSION, type Checkpoint, type CheckpointNpc } from './checkpoint';
import { isCheckpoint } from './checkpoint-shape';
import { normalizeDesign } from './design-stats';
import type { MainEffects } from './main-effects';
import { createTank, deactivateTankData } from './tank';
import { addTankChild, removeTankChild } from './tank-display';
import { World, fieldConnectionKey } from './world';

/** What the caller's profile and screen bring to a run; none of it is part of a checkpoint. */
export interface RestoreOptions {
  mainEffects?: MainEffects;
  profileClass?: ProfileClassAllowance;
  secondaryHelpSeen?: boolean;
  /** The photoreal test's options; they come from the switch, never from a checkpoint. */
  journey?: boolean;
  testRun?: boolean;
}

export type RestoreResult =
  { ok: true; world: World } | { ok: false; reason: 'does-not-match' | 'malformed' };

/**
 * Builds a `World` that goes on from a checkpoint, or says why it cannot. It never throws. Only
 * another save-format version does not match; the stat-formula version never decides that.
 *
 * Links, targets and display state are made again, not read. The player starts fresh: no status
 * effects, cooldowns ready, forcefield full. There are no shots, effects or loose bubbles.
 */
export function restoreCheckpoint(data: unknown, options: RestoreOptions = {}): RestoreResult {
  try {
    // Copied first: what is checked is what is used, and the run shares no object with the caller.
    const copy: unknown = structuredClone(data);
    const version = (copy as Partial<Checkpoint> | null)?.version;
    // Only a whole version number says that another version wrote it; anything else is damage.
    const whole = Number.isSafeInteger(version) && version! >= 0;
    if (whole && version !== CHECKPOINT_VERSION) return { ok: false, reason: 'does-not-match' };
    if (!whole || !isCheckpoint(copy)) return { ok: false, reason: 'malformed' };
    return { ok: true, world: rebuild(copy, options) };
  } catch {
    return { ok: false, reason: 'malformed' };
  }
}

function rebuild(checkpoint: Checkpoint, options: RestoreOptions): World {
  const { level, tank, map, enemySources } = checkpoint;
  // The constructor makes the player from the last tank of the history it is given.
  const world = new World(
    enemySources.localTanks,
    [...checkpoint.history.slice(0, level), tank.design],
    checkpoint.rng,
    options.mainEffects,
    options.profileClass,
    checkpoint.avatarLibrary,
    undefined,
    options.secondaryHelpSeen,
    false,
    // A save from before sources existed says neither: it had its tanks mixed in, if it had any.
    enemySources.mix
      ? { mix: enemySources.mix, sources: enemySources.sources ?? [] }
      : enemySourcesOf(enemySources.localTanks.length > 0),
    { journey: options.journey, testRun: options.testRun },
  );
  world.progression = { level, history: checkpoint.history.map(normalizeDesign) };
  world.growth = checkpoint.growth;
  // Only the run's own counters: the data may carry more.
  for (const key of Object.keys(world.stats) as (keyof Stats)[])
    world.stats[key] = checkpoint.stats[key];
  world.restoreUnlockedParts(checkpoint.unlockedParts);
  world.bossTriggered = checkpoint.boss.triggered;
  world.bossDefeated = checkpoint.boss.defeated;
  world.bossesBeaten = [...checkpoint.boss.beaten];
  world.fallenBossId = checkpoint.boss.fallen ?? null;
  // A wave arena that was left unfinished stays an arena, and starts over, after a reload.
  for (const site of checkpoint.arenaSites ?? []) world.arenaSites.add(site);

  // Equal designs are one object, so their stats are worked out once.
  const designs = new Map<string, TankDesign>();
  const shared = (design: TankDesign) => {
    const key = JSON.stringify(design);
    const known = designs.get(key);
    if (known) return known;
    designs.set(key, design);
    return design;
  };
  world.roster.restore({
    ...enemySources.roster,
    units: enemySources.roster.units.map(({ key, tanks }) => ({ key, tanks: tanks.map(shared) })),
  });
  // Rebuilt tanks get new uids: bay minions find their owner again by the uid the save knew it by.
  const bayTanks = new Map<number, Tank>(),
    bayMinions: [Tank, number][] = [];
  const build = (saved: CheckpointNpc, side: 'enemy' | 'ally') => {
    const tank = buildNpc(world, saved, shared(saved.design), side, shared);
    if (saved.bayId !== undefined) bayTanks.set(saved.bayId, tank);
    if (saved.bayOwner !== undefined) bayMinions.push([tank, saved.bayOwner]);
    return tank;
  };

  // The field the player is in takes the place of the start field, with its displays. The other
  // fields come first: while no tank stands in the current one, a cached enemy picks no target
  // among them.
  const current = world.currentWrapper;
  let here: CheckpointNpc[] = [];
  world.fields.clear();
  for (const { kept, destroyed, col, row, scale, cleared, boss, tutorial } of map.fields) {
    const isHere = col === map.position.col && row === map.position.row;
    const field: Field = isHere
      ? current
      : { col, row, scale, cleared, boss, tutorial, enemies: [] };
    Object.assign(field, { col, row, scale, cleared, boss, tutorial });
    if (destroyed) field.destroyed = true;
    world.fields.set(`${col},${row}`, field);
    if (isHere) here = kept!.enemies;
    else if (kept) {
      field.enemies = kept.enemies.map((saved) => build(saved, 'enemy'));
      world.cache.store({
        ...field,
        scale: kept.scale,
        destroyed: kept.destroyed,
        enemies: field.enemies,
      });
    }
  }
  for (const { from, to } of map.connections)
    world.connections.set(fieldConnectionKey(from, to), { from, to });
  world.mapPosition = map.position;
  world.cameFrom = map.cameFrom;
  world.fieldVisit = new FieldVisit(map.visit.starting);
  world.fieldVisit.completed = map.visit.completed;

  world.fieldDisplays.setupChildren(current, current.scale);
  world.fieldDisplays.selectTutorial(current, current.tutorial as TutorialStage);
  for (const axis of ['scaleY', 'scaleX'] as const)
    world.worldDisplays.setCollapseScale(current, 'highlight', axis, current.scale);

  const runtime = world.runtimeFor(current);
  for (const saved of here) {
    const enemy = build(saved, 'enemy');
    world.attachActor(enemy, current);
    current.enemies.push(enemy);
  }
  for (const saved of checkpoint.allies) {
    const ally = build(saved, 'ally');
    world.attachActor(ally, current);
    runtime.allies.push(ally);
  }
  for (const [minion, owner] of bayMinions) {
    const tank = bayTanks.get(owner);
    if (tank) minion.bayOwner = tank.uid;
  }
  // A living piñata does not hold the field: the slider shows as if the field were empty.
  if (holdsNoField(current.enemies)) world.editSlider.trigger(level, world.mapMode);
  // A destroyed enemy that still waited for its removal: a stand-in for the removal to count.
  for (const identity of map.uncounted) {
    const gone = createTank(world.nextId(), ENEMIES[0], 'enemy');
    gone.rosterIdentity = identity;
    deactivateTankData(gone);
    gone.dead = true;
    current.enemies.push(gone);
    runtime.enemyRemovals.push(gone);
  }

  // The field moves under the tank, as it does in play.
  world.shiftFieldObjects({ x: tank.x, y: tank.y });
  world.player.rotation = tank.rotation;
  world.player.life = tank.life;
  // Last: building the tanks drew numbers of its own.
  world.rng.state = checkpoint.rng;
  if (checkpoint.pinataRng !== undefined) world.pinataRng.state = checkpoint.pinataRng;
  if (checkpoint.suggestRng !== undefined) world.suggestRng.state = checkpoint.suggestRng;
  return world;
}

/** The part categories a regular enemy fired up to v0.4.0, so the ones an older save has clocks for. */
const OLD_ENEMY_CATEGORIES: readonly number[] = [4, 6];

/** A tank as a new one of its design, with the saved values written over it. */
function buildNpc(
  world: World,
  saved: CheckpointNpc,
  design: TankDesign,
  side: 'enemy' | 'ally',
  shared: (design: TankDesign) => TankDesign,
): Tank {
  const { x, y, maxLife, life, boss } = saved;
  const tank = createTank(
    world.nextId(),
    design,
    side,
    x,
    y,
    maxLife,
    life,
    world,
    boss,
    saved.pinata === true,
  );
  tank.rotation = saved.rotation;
  tank.reward = saved.reward;
  if (saved.escortRings) tank.escortRings = saved.escortRings;
  tank.hiddenParts = new Set(saved.hiddenParts);
  tank.removedParts = new Set(saved.removedParts);
  for (const key of saved.removedParts) removeTankChild(tank, `part:${key}`);
  tank.degradation = saved.degradation;
  const { infected, ...status } = saved.status;
  tank.status = { ...status, infect: infected ? Infinity : 0 };
  tank.stunned = status.stun > 0;
  if (infected) {
    tank.infectStartedAt = tank.artAge;
    world.poseStore.startInfection(tank);
    addTankChild(tank, 'infection');
  }
  tank.infectCounter = saved.infectCounter;
  tank.forcefield = saved.forcefield.strength;
  tank.forcefieldReady = saved.forcefield.ready;
  tank.forcefieldCounter = saved.forcefield.counter;
  tank.alpha = saved.alpha;
  // A part that has left the tank has no clocks any more; every other one must have them.
  const made = [...tank.guns],
    unread = [...tank.guns];
  tank.guns = saved.guns.map((clocks) => {
    const index = unread.findIndex((gun) => gun.part.key === clocks.key);
    if (index < 0) throw new Error(`No part ${clocks.key} in ${design.id}`);
    const [gun] = unread.splice(index, 1);
    const { counter, burst, burstTimer, rotatingCycle, suppressionCycle, phasing } = clocks;
    const { spikeCooldown, spawnDesign } = clocks;
    // Named one by one: nothing else in the data may reach the part.
    Object.assign(gun, { counter, burst, burstTimer });
    if (rotatingCycle) gun.rotatingCycle = rotatingCycle;
    if (suppressionCycle) gun.suppressionCycle = suppressionCycle;
    if (phasing) gun.phasing = phasing;
    if (spikeCooldown) gun.spikeContacts = [{ target: world.player, remaining: spikeCooldown }];
    if (spawnDesign) gun.spawnDesign = shared(spawnDesign);
    return gun;
  });
  // A save from before decisions 180 and 186 kept an enemy's clocks for its 4xxx and 6xxx parts
  // only. The parts it fires since then start with fresh clocks, in the tank's own part order.
  const fresh = unread.filter(
    (gun) =>
      side === 'enemy' &&
      !boss &&
      !OLD_ENEMY_CATEGORIES.includes(Math.floor(gun.part.type / 1000)) &&
      !tank.removedParts.has(gun.part.key),
  );
  if (unread.some((gun) => !tank.removedParts.has(gun.part.key) && !fresh.includes(gun)))
    throw new Error(`Parts of ${design.id} have no clocks`);
  if (fresh.length)
    tank.guns = made.filter((gun) => fresh.includes(gun) || tank.guns.includes(gun));
  return tank;
}
