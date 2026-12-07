import { costs } from '../data/catalog';
import { tankStats, usableFromLevel } from '../simulation/tank-stats';
import { editorStatsBar } from './editor-stats-bar';
import { hasUnseenVersion, type Subscription } from './subscriptions';
import type { TankDesign } from './types';
import { upgradeWeaponLine } from './upgrade-screen';
import type { WorkshopVersionSummary } from './workshop-api';

/**
 * What the version picker says (plan, workstream G, "Library"; mockup `version-picker.png`;
 * decisions 102, 103, 118, 127 to 129): a subscribed tank's versions, newest on the left, each a
 * column of facts that line up row by row so all versions compare in one view. Pure data, no
 * browser.
 */

/** The rows of the table, in the order they are drawn. The first three are "the most important spec". */
export const PICKER_ROWS = [
  { key: 'primary', label: 'Primary', main: true },
  { key: 'secondary', label: 'Secondary', main: true },
  { key: 'passive', label: 'Passive', main: true },
  { key: 'tier', label: 'Tier', main: false },
  { key: 'health', label: 'Health', main: false },
  { key: 'speed', label: 'Speed', main: false },
  { key: 'turnRate', label: 'Turn rate', main: false },
  { key: 'reward', label: 'Reward', main: false },
  { key: 'difficulty', label: 'Difficulty', main: false },
  { key: 'usableFrom', label: 'Usable from level', main: false },
  { key: 'parts', label: 'Parts', main: false },
  { key: 'gp', label: 'GP', main: false },
  { key: 'bp', label: 'BP', main: false },
] as const;
export type PickerRowKey = (typeof PICKER_ROWS)[number]['key'];
export type PickerCells = Record<PickerRowKey, string>;

/** What a cell says for a fact a version cannot give (a code the game cannot read). */
export const NO_FACT = '—';

/**
 * The facts of one version, as the table prints them. The weapon lines are the card's (named in
 * full); the numbers are the editor's bar, so a tank reads the same in both. A design the game
 * cannot read has none: every cell is a dash.
 */
export function pickerCells(design: TankDesign | null): PickerCells {
  if (!design) {
    return Object.fromEntries(PICKER_ROWS.map((row) => [row.key, NO_FACT])) as PickerCells;
  }
  const bar = editorStatsBar(design.parts, design.avatar, 0),
    stats = tankStats({ parts: design.parts, role: design.avatar ? 'player' : 'enemy' }),
    usable = design.avatar ? usableFromLevel(stats.tier, design.parts) : undefined,
    { gp, bp } = costs(design.parts);
  return {
    primary: upgradeWeaponLine(design, 2),
    secondary: upgradeWeaponLine(design, 3),
    passive: upgradeWeaponLine(design, 5),
    tier: `Tier ${stats.tier}`,
    health: bar.health,
    speed: bar.speed,
    turnRate: bar.turnRate,
    reward: String(stats.reward),
    difficulty: bar.difficulty,
    usableFrom: usable === undefined || usable === null ? NO_FACT : String(usable),
    parts: String(design.parts.length),
    gp: String(gp),
    bp: String(bp),
  };
}

/** A date as the picker prints it: "6 Dec 2026", in UTC so every device reads the same day. */
export function pickerDate(ms: number): string {
  const day = new Date(ms);
  if (Number.isNaN(day.getTime())) return '';
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${day.getUTCDate()} ${months[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

/** One column of the picker. */
export interface PickerColumn {
  version: number;
  /** "v3". */
  label: string;
  /** The day it was published, or '' when the workshop did not say. */
  date: string;
  /** The publisher's note on the version (decision 129), or null for none. */
  changeNote: string | null;
  /** The version the player holds now: marked "Yours", and the one picked (decision 102). */
  yours: boolean;
  /** A version the player has not seen (decision 103): marked "New". */
  isNew: boolean;
}

/**
 * The columns for a subscription, newest first. A version is new when it is newer than the newest
 * the player has seen and than the one held. The version held is always a column, even when the
 * workshop's list leaves it out (it was reached offline): the player can always see what they have.
 */
export function pickerColumns(
  subscription: Subscription,
  versions: readonly WorkshopVersionSummary[],
): PickerColumn[] {
  const known = new Map(versions.map((v) => [v.version, v]));
  if (!known.has(subscription.version))
    known.set(subscription.version, {
      version: subscription.version,
      changeNote: null,
      publishedAt: Number.NaN,
      tier: 0,
      usableAsEnemy: false,
      usableByPlayer: false,
    });
  return [...known.values()]
    .sort((a, b) => b.version - a.version)
    .map((v) => ({
      version: v.version,
      label: `v${v.version}`,
      date: pickerDate(v.publishedAt),
      changeNote: v.changeNote?.trim() ? v.changeNote.trim() : null,
      yours: v.version === subscription.version,
      isNew: v.version > subscription.seenVersion && v.version > subscription.version,
    }));
}

/**
 * The banner over the columns when a version is out that the player had not seen when they opened
 * the picker ("Upgrade"; decision 103), or null. It names the newest version and says the tank
 * stays where it is until the player picks another (decision 102).
 */
export function pickerBanner(
  subscription: Subscription,
  seenBefore: number,
  columns: readonly PickerColumn[],
): string | null {
  if (
    subscription.latestVersion <= seenBefore ||
    subscription.latestVersion <= subscription.version
  )
    return null;
  const newest = columns.find((c) => c.version === subscription.latestVersion);
  const when = newest?.date ? ` (${newest.date})` : '';
  return `v${subscription.latestVersion} is new${when}. Your tank stays on v${subscription.version} until you pick another.`;
}

/** The label of the library button: "Upgrade" for a newer version unseen, else "Pick a version". */
export function versionButtonLabel(subscription: Subscription): 'Upgrade' | 'Pick a version' {
  return hasUnseenVersion(subscription) ? 'Upgrade' : 'Pick a version';
}
