/**
 * What a feedback report reads from a run's World: the player's tank, the run's extras and the
 * upgrade screen's offers. Read only: it never calls `getOffers`, `suggestTanks`, `usableOffers` or
 * anything else that draws from a random generator or unlocks parts, and it changes nothing in the
 * World (a test fingerprints the World before and after). Only ids, names and numbers go out: no
 * author names.
 */
import { tankStats } from '../simulation/tank-stats';
import type { World } from '../simulation/world';
import type {
  FeedbackRun,
  FeedbackTank,
  FeedbackUpgrade,
  FeedbackUpgradeChoice,
} from './feedback-details';
import { tankSourceOf } from './feedback-library';
import type { Subscription } from './subscriptions';
import type { TankDesign } from './types';

/**
 * The most upgrade screens the diagnostics file lists. Kept here, not in the builder, because the
 * shell trims its history while playing and the builder is only loaded when Feedback opens.
 */
export const DIAGNOSTICS_UPGRADES_MAX = 50;

export interface WorldLibrary {
  own: readonly TankDesign[];
  subscriptions: readonly Subscription[];
}

export function feedbackTank(world: World, library: WorldLibrary): FeedbackTank {
  const { player } = world;
  const design = player.design;
  const stats = tankStats({ parts: design.parts, role: design.avatar ? 'player' : 'enemy' });
  return {
    id: design.id,
    name: design.name,
    source: tankSourceOf(design.id, library.own, library.subscriptions) ?? undefined,
    code: design.sourceCode,
    tier: stats.tier,
    classId: design.classId,
    health: player.life,
    maxHealth: player.maxLife,
    speed: stats.speed,
    reward: player.reward,
    avatar: design.avatar,
    history: world.progression.history.map((held) => held.id),
  };
}

/** The run's extras; the shell fills in the fields it already reads. */
export function feedbackRunExtras(world: World): FeedbackRun {
  const enemies = world.currentWrapper.enemies.filter((enemy) => !enemy.dead);
  let cleared = 0;
  for (const field of world.fields.values()) if (field.cleared) cleared += 1;
  return {
    fieldsCleared: cleared,
    enemiesAlive: enemies.length,
    alliesAlive: world.allies.filter((ally) => !ally.dead).length,
    bossActive: enemies.some((enemy) => enemy.boss),
  };
}

function choiceOf(design: TankDesign, library: WorldLibrary): FeedbackUpgradeChoice {
  const source = tankSourceOf(design.id, library.own, library.subscriptions);
  return { id: design.id, tier: design.classId, ...(source && { source }) };
}

/**
 * The upgrade screen as it opens: the offers and suggestions the World has already drawn. Call it
 * only after the simulation has drawn them (the menu's open callback).
 */
export function feedbackUpgradeOpened(world: World, library: WorldLibrary): FeedbackUpgrade {
  return {
    level: world.progression.level,
    frame: world.stats.frames,
    offers: world.offers.map((design) => choiceOf(design, library)),
    suggested: world.suggested.map((design) => choiceOf(design, library)),
  };
}

/** The tank the level ended up with, or null when none was placed (`history[level]`). */
export function feedbackUpgradeChosen(world: World): string | null {
  return world.progression.history[world.progression.level]?.id ?? null;
}
