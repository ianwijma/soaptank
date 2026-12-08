import { TIER_COUNT } from './tiers';
import type { WorkshopPack, WorkshopPackSummary, WorkshopPackTank } from './workshop-api';

/**
 * What the weekly packs page says (plan, workstream G, "Packs"; mockup `mockups/v6/packs.png`;
 * decisions 94, 111, 112, 116, 139). Pure data, no browser: the ribbon of weeks, the poster's tier
 * columns and the words. The page itself is `components/workshop/packs-page.tsx`.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** How many tanks a poster column shows before "+ n more" (the mockup draws seven). */
export const COLUMN_ROWS = 7;

const dateOf = (week: string) => new Date(`${week}T00:00:00Z`);

/** The ISO week number of a pack's date: 2026-12-04 is week 49 (the poster's "Week 49"). */
export function isoWeekNumber(week: string): number {
  const day = dateOf(week);
  // The Thursday of that week decides the year of the week; the week is counted from its 1 January.
  const thursday = new Date(day.getTime() + (3 - ((day.getUTCDay() + 6) % 7)) * DAY_MS);
  const jan1 = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.floor((thursday.getTime() - jan1) / (7 * DAY_MS)) + 1;
}

/** "Week 49". */
export function weekTitle(week: string): string {
  return `Week ${isoWeekNumber(week)}`;
}

/** "4 Dec". */
export function shortDate(week: string): string {
  const day = dateOf(week);
  return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
}

/** "Fri 4 Dec 2026". */
export function longDate(week: string): string {
  const day = dateOf(week);
  return `${WEEKDAYS[day.getUTCDay()]} ${shortDate(week)} ${day.getUTCFullYear()}`;
}

/** "built Fri 4 Dec 2026, 06:00 UTC": when the server made the pack, from its own clock. */
export function builtText(builtAt: number): string {
  const at = new Date(builtAt);
  const time = `${String(at.getUTCHours()).padStart(2, '0')}:${String(at.getUTCMinutes()).padStart(2, '0')}`;
  return `built ${WEEKDAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}, ${time} UTC`;
}

export interface RibbonWeek {
  week: string;
  /** "Week 47". */
  title: string;
  /** "20 Nov", or "this week" for the newest pack. */
  note: string;
  /** This is the newest pack. */
  latest: boolean;
  /** This is the pack the page shows. */
  shown: boolean;
}

/**
 * The ribbon (decisions 94 and 139): every week that has a pack, the oldest on the left and this
 * week's on the right. The list from the server is newest first; a week that is listed twice is
 * one chip.
 */
export function ribbonOf(
  packs: readonly Pick<WorkshopPackSummary, 'week'>[],
  shown: string | null,
): RibbonWeek[] {
  const weeks = [...new Set(packs.map((pack) => pack.week))].sort();
  const latest = weeks.at(-1) ?? null;
  return weeks.map((week) => ({
    week,
    title: weekTitle(week),
    note: week === latest ? 'this week' : shortDate(week),
    latest: week === latest,
    shown: week === shown,
  }));
}

/** The week the page shows: the one in the address, or this week's, which is the newest pack. */
export function shownWeek(
  packs: readonly Pick<WorkshopPackSummary, 'week'>[],
  asked: string | null,
): string | null {
  if (asked !== null) return asked;
  return packs.reduce<string | null>(
    (best, { week }) => (best === null || week > best ? week : best),
    null,
  );
}

/** Whether the shown week is an earlier one: "Back to this week" is offered then (decision 94). */
export function isEarlierWeek(
  packs: readonly Pick<WorkshopPackSummary, 'week'>[],
  shown: string | null,
): boolean {
  const latest = shownWeek(packs, null);
  return latest !== null && shown !== null && shown !== latest;
}

export interface PosterColumn {
  tier: number;
  /** Every tank of the tier in this pack, by rank. */
  tanks: WorkshopPackTank[];
  /** What shows before "+ n more". */
  first: WorkshopPackTank[];
  /** How many more there are. */
  more: number;
  /** "10 tanks", "9 tanks · thin tier" (fewer than the pack's setting), "No tanks". */
  count: string;
  thin: boolean;
}

/** "10 tanks", "1 tank", "No tanks". */
export function tanksText(count: number): string {
  return count === 0 ? 'No tanks' : `${count} tank${count === 1 ? '' : 's'}`;
}

/** The poster: one column for every tier, an empty one where the pack has no tank of that tier. */
export function columnsOf(pack: WorkshopPack): PosterColumn[] {
  return Array.from({ length: TIER_COUNT }, (_, index) => {
    const tier = index + 1;
    const tanks = pack.tiers.find((held) => held.tier === tier)?.tanks ?? [];
    const thin = tanks.length > 0 && tanks.length < pack.perTier;
    return {
      tier,
      tanks,
      first: tanks.slice(0, COLUMN_ROWS),
      more: Math.max(0, tanks.length - COLUMN_ROWS),
      count: `${tanksText(tanks.length)}${thin ? ' · thin tier' : ''}`,
      thin,
    };
  });
}

/** The facts line of a pack: what it is made of (decision 112: the tanks per tier is a setting). */
export function packFacts(pack: Pick<WorkshopPack, 'perTier' | 'builtAt'>): string {
  return `${builtText(pack.builtAt)}. The most used tanks of the past 7 days, up to ${pack.perTier} per tier. Only tanks marked usable as an enemy.`;
}

/** The newest pack of the list (this week's), or none. */
export function newestPack(packs: readonly WorkshopPackSummary[]): WorkshopPackSummary | null {
  const week = shownWeek(packs, null);
  return packs.find((pack) => pack.week === week) ?? null;
}

/**
 * What the pinned bar at the foot of Browse says about this week's pack (mockup `browse.png`,
 * variant A: "New weekly pack, week, tanks, built"): "Week 49 · 53 tanks · built Fri 4 Dec 2026,
 * 06:00 UTC". UNCONFIRMED: the mockup's "New" is not drawn on the bar or the tab, since no decision
 * says when a pack stops being new.
 */
export const PACK_BAR_TITLE = "This week's pack";
export function packBarFacts(
  pack: Pick<WorkshopPackSummary, 'week' | 'tanks' | 'builtAt'>,
): string {
  return `${weekTitle(pack.week)} · ${tanksText(pack.tanks)} · ${builtText(pack.builtAt)}`;
}

/** The address of a pack, for Share: the same on every device (decision 111). */
export function packPath(week: string): string {
  return `/workshop/packs/${week}`;
}

export const PACKS_EMPTY = {
  title: 'No weekly pack yet',
  body: 'A new pack is made every Friday from the most used tanks of the week. The first one is not there yet.',
};
export const PACK_MISSING = {
  title: 'No pack for that week',
  body: 'The workshop has no weekly pack for that date. Pick a week from the ribbon.',
};
