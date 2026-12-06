// What the new editor's bottom bar shows (plan, workstream E: "Live stats"): the tank's numbers
// from `tankStats`, as the words and fractions the bar prints. Pure data, no browser.

import { costs } from '../data/catalog';
import { creatorBudget } from '../simulation/editor-validation';
import { tankStats, usableFromLevel, type StatPart } from '../simulation/tank-stats';
import { distanceToNextTier } from './tiers';

/** Today's complexity cap (`designer.ts`, `editor-palette.ts`); step 12 sets the tier 7 and 8 caps. */
export const EDITOR_BP_CAP = 100;

/** A used amount against what is allowed; `over` when it does not fit. */
export interface EditorMeter {
  used: number;
  allowed: number;
  over: boolean;
}

export interface EditorStatsBar {
  /** Gun points used and allowed. */
  gp: EditorMeter;
  /** Complexity (bubble points) used and allowed. */
  bp: EditorMeter;
  tier: string;
  /** The tier as a number (1 to 6), for what is drawn by it. */
  tierNumber: number;
  health: string;
  speed: string;
  turnRate: string;
  /** The size, and how far the next tier is. */
  size: string;
  /** The first level a player can use the tank from; only a player-role design has one. */
  usableFrom: string;
  difficulty: string;
}

const meter = (used: number, allowed: number): EditorMeter => ({
  used,
  allowed,
  over: used > allowed,
});

/** At most two decimals, none when whole. */
const trimmed = (value: number) => String(Math.round(value * 100) / 100);

/**
 * The bar of a build. `avatar` is the design's role (a player-role tank has a speed factor and a
 * usable-from level); `asPlayer` is how it is used, which sets the gun points allowed (the
 * standalone editor follows the design, an edit in a run plays it as the player's tank).
 */
export function editorStatsBar(
  parts: readonly StatPart[],
  avatar: boolean,
  level: number,
  asPlayer: boolean = avatar,
): EditorStatsBar {
  const stats = tankStats({ parts, role: avatar ? 'player' : 'enemy' }),
    { gp, bp } = costs(parts),
    toNext = distanceToNextTier(stats.size),
    usable = avatar ? usableFromLevel(stats.tier, parts) : undefined;
  return {
    gp: meter(gp, creatorBudget(stats.tier, level, asPlayer)),
    bp: meter(bp, EDITOR_BP_CAP),
    tier: `Tier ${stats.tier}`,
    tierNumber: stats.tier,
    health: String(stats.health),
    // A player's speed is its tier's factor, shown as a percent as the old creator does.
    speed: avatar ? `${Math.round(stats.speed * 100)}%` : trimmed(stats.speed),
    turnRate: String(stats.turnRate),
    size: `${stats.size} · ${toNext === null ? 'largest tier' : `${toNext} to Tier ${stats.tier + 1}`}`,
    usableFrom: usable === undefined ? '—' : usable === null ? 'No level' : String(usable),
    difficulty: String(stats.difficulty),
  };
}

/** How much of its bar a meter fills, 0 to 1; a bar that allows nothing is full once it is used. */
export const meterShare = ({ used, allowed }: EditorMeter): number =>
  allowed > 0 ? Math.min(1, used / allowed) : used > 0 ? 1 : 0;
