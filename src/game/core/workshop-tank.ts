import { costs } from '../data/catalog';
import { tankStats, usableFromLevel } from '../simulation/tank-stats';
import type { TankDesign } from './types';
import { upgradeWeaponLine } from './upgrade-screen';
import type { WorkshopVersionSummary } from './workshop-api';

/**
 * What a workshop tank's page says about the tank it shows (plan, workstream G, "Tank page";
 * decisions 105 and 132): the numbers come from the tank's own code, with the game's own formulas
 * (decision 106: "stats come from the same code"), never from anything the server stored. Pure data.
 */

/** The four reasons a report can give (decision 132). No "Other", no free text anywhere. */
export const REPORT_REASONS = [
  { id: 'offensive-text', label: 'Offensive name or note' },
  { id: 'offensive-drawing', label: 'Offensive drawing' },
  { id: 'broken', label: 'Broken or unfair tank' },
  { id: 'spam', label: 'Spam or copy' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['id'];

export function isReportReason(value: unknown): value is ReportReason {
  return REPORT_REASONS.some((reason) => reason.id === value);
}

/** One weapon line: its label and what the tank carries there, named in full (decision 24). */
export interface WeaponLine {
  label: 'Primary' | 'Secondary' | 'Passive';
  text: string;
}

/** The three weapon lines of a tank: primary, secondary and passive, in full. */
export function weaponLines(design: TankDesign): WeaponLine[] {
  return [
    { label: 'Primary', text: upgradeWeaponLine(design, 2) },
    { label: 'Secondary', text: upgradeWeaponLine(design, 3) },
    { label: 'Passive', text: upgradeWeaponLine(design, 5) },
  ];
}

export interface TankPageFacts {
  /** The role the numbers are for: the player's when the tank is marked for the player (decision 40). */
  role: 'player' | 'enemy';
  /** How many parts the tank has (decision 105). */
  parts: number;
  /** Weapon (gun) points and complexity (bubble points) the parts cost (decision 105). */
  gp: number;
  bp: number;
  tier: number;
  health: number;
  /** An enemy's speed is pixels a frame; a player's is the tier's factor as a percent. */
  speed: string;
  turnRate: string;
  reward: number;
  /** The first level a player can use it from; null for an enemy-only tank or when no level fits. */
  usableFrom: number | null;
  weapons: WeaponLine[];
}

const trimmed = (value: number) => String(Math.round(value * 100) / 100);

/**
 * The facts of `design`, read for the roles `marks` say it is marked for. A tank marked for both
 * shows the player's numbers (the stats of the role the player uses it in).
 */
export function tankPageFacts(
  design: TankDesign,
  marks: Pick<WorkshopVersionSummary, 'usableByPlayer' | 'usableAsEnemy'>,
): TankPageFacts {
  const role = marks.usableByPlayer ? 'player' : 'enemy',
    stats = tankStats({ parts: design.parts, role }),
    { gp, bp } = costs(design.parts);
  return {
    role,
    parts: design.parts.length,
    gp,
    bp,
    tier: stats.tier,
    health: stats.health,
    speed: role === 'player' ? `${Math.round(stats.speed * 100)}%` : trimmed(stats.speed),
    turnRate: String(stats.turnRate),
    reward: stats.reward,
    usableFrom: role === 'player' ? usableFromLevel(stats.tier, design.parts) : null,
    weapons: weaponLines(design),
  };
}
