import { and, eq, isNull, lte, max, sql } from 'drizzle-orm';
import { writeTransaction, type Connection } from '../db';
import { newId } from '../ids';
import { recentFromDay } from '../routes/tanks';
import { packEntries, packs, tankVersions, tanks, useCounts, users } from '../schema';
import { getSetting } from '../settings';

/**
 * The weekly pack build (plan G, "Packs"; decisions 111 and 112). A plain command, run on a
 * schedule (`bun index.js weekly-pack`, `jobs/index.ts`) and safe to run any number of times.
 *
 * - **When.** Every Friday at 06:00 UTC. The pack is named by the date of that Friday (decision
 *   111: `/workshop/packs/2026-12-11`). A run at any other time builds nothing new unless a due
 *   Friday has no pack yet.
 * - **Catch-up.** A run builds every Friday since the last pack that is already due, one pack
 *   each, oldest first. Each is built as it would have been on its Friday: the same days, the same
 *   version of each tank (the latest published by then) and the same ranking. With no pack yet
 *   (a new server) only the latest due Friday is built, not every week back to the beginning.
 * - **Who is in.** Only tanks whose version of that moment is marked usable as an enemy (the role
 *   rule), not removed, with at least one use of their own choosing in the week. UNCONFIRMED: a
 *   tank its publisher hid from the page (decision 110) stays eligible, as the plan said ("stays
 *   in packs"; decision 110 only speaks of Browse and search). `HIDDEN_TANKS_ARE_ELIGIBLE`
 *   changes it.
 * - **Ranking.** Per tier, by uses where the player chose the tank, over the seven UTC days before
 *   the Friday (the days are closed by then, since a use is dated by the day it was reported).
 *   Ties go to the higher overall use up to then, then to the tank published first, then to the
 *   id, so the order is the same on every run. A tier takes the "tanks per tier" setting (112),
 *   read once when the run starts.
 * - **Frozen.** Each entry is the pack's own copy: the version, the name, the publisher's handle
 *   and the code as they were that Friday. Later versions, a deleted account or a removal do not
 *   change the entry (a removed tank is left out when the pack is read).
 * - **Repeatable.** `packs` has one row per kind and week, a week that has a pack is never built
 *   again, and a pack with its entries is written in one transaction.
 * - **Empty.** A week in which no tank qualifies makes no pack (UNCONFIRMED: an empty pack in the
 *   list of weeks helps nobody). The job looks at that Friday again next time, which is cheap.
 * - **Too late to rank.** The roll-up (`rollup.ts`) folds days older than 30 into one row, so a
 *   week whose seven days reach back past the roll-up's window (a catch-up of about 3 weeks or
 *   more, after the roll-up has run) cannot be ranked. It makes no pack and is reported as empty.
 *   Running this job before the roll-up on a day when it is due avoids it.
 * - **A removed tank** is left out of a pack at build time; one removed after the Friday is also
 *   left out of a catch-up of that Friday (the build looks at what is true when it runs).
 */

/** The pack kind of this build. Other "top X" packs would use another kind in the same tables. */
export const WEEKLY_PACK_KIND = 'weekly-top';
/** Friday, as `Date.getUTCDay` counts it. */
const FRIDAY = 5;
/** The hour (UTC) the pack is due on Friday (decided: 06:00 UTC). */
export const BUILD_HOUR_UTC = 6;
/** The days before the Friday whose uses are ranked (decided: the past seven days). */
export const RANKING_DAYS = 7;
/** UNCONFIRMED, see above. */
export const HIDDEN_TANKS_ARE_ELIGIBLE = true;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The moment the pack of the Friday dated `week` is due. */
export const dueAt = (week: string) => Date.parse(`${week}T00:00:00Z`) + BUILD_HOUR_UTC * HOUR;

/** The most recent Friday 06:00 UTC that is not after `now`, in milliseconds. */
export function latestDue(now: number): number {
  const midnight = Math.floor(now / DAY) * DAY;
  const back = (new Date(now).getUTCDay() - FRIDAY + 7) % 7;
  const candidate = midnight - back * DAY + BUILD_HOUR_UTC * HOUR;
  return candidate > now ? candidate - 7 * DAY : candidate;
}

export interface WeeklyPackResult {
  /** The weeks (Friday dates) a pack was made for in this run, oldest first. */
  built: string[];
  /** The weeks that were due and had no tank to put in. */
  empty: string[];
}

type Tx = Parameters<Parameters<Connection['db']['transaction']>[0]>[0];

export function buildWeeklyPacks(connection: Connection, now: number): WeeklyPackResult {
  const result: WeeklyPackResult = { built: [], empty: [] };
  const perTier = getSetting(connection, 'tanks-per-tier');
  const last = connection.db
    .select({ week: max(packs.week) })
    .from(packs)
    .where(eq(packs.kind, WEEKLY_PACK_KIND))
    .get()?.week;
  const latest = latestDue(now);
  const due: number[] = [];
  if (last == null) due.push(latest);
  else for (let at = dueAt(last) + 7 * DAY; at <= latest; at += 7 * DAY) due.push(at);

  for (const at of due) {
    const week = isoDay(at);
    const outcome = writeTransaction(connection, (tx) => {
      const exists = tx
        .select({ id: packs.id })
        .from(packs)
        .where(and(eq(packs.kind, WEEKLY_PACK_KIND), eq(packs.week, week)))
        .get();
      if (exists) return 'exists';
      return writePack(tx, week, at, now, perTier) ? 'built' : 'empty';
    });
    if (outcome === 'built') result.built.push(week);
    else if (outcome === 'empty') result.empty.push(week);
  }
  return result;
}

/** The pack of the Friday `week`, due at `at`. False, and nothing written, when it would be empty. */
function writePack(tx: Tx, week: string, at: number, builtAt: number, perTier: number): boolean {
  const from = isoDay(at - RANKING_DAYS * DAY);
  // The roll-up has folded the days before its window into one row: a week whose days reach back
  // past that cannot be ranked, so it is left out rather than built wrong and kept for good.
  if (from < recentFromDay(builtAt)) return false;
  // The version a tank had at that moment: the latest published by then.
  const versionThen = sql`(select max(v.version) from tank_versions v where v.tank_id = ${tanks.id} and v.published_at <= ${at})`;
  const candidates = tx
    .select({
      id: tanks.id,
      name: tanks.name,
      createdAt: tanks.createdAt,
      version: tankVersions.version,
      code: tankVersions.code,
      tier: tankVersions.tier,
      handle: users.handle,
      weekUses: sql<number>`coalesce((select sum(${useCounts.count}) from ${useCounts} where ${useCounts.tankId} = ${tanks.id} and ${useCounts.kind} = 'chosen' and ${useCounts.day} >= ${from} and ${useCounts.day} < ${week}), 0)`,
      overall: sql<number>`coalesce((select sum(${useCounts.count}) from ${useCounts} where ${useCounts.tankId} = ${tanks.id} and ${useCounts.day} < ${week}), 0)`,
    })
    .from(tanks)
    .innerJoin(
      tankVersions,
      and(eq(tankVersions.tankId, tanks.id), eq(tankVersions.version, versionThen)),
    )
    .innerJoin(users, eq(users.id, tanks.ownerId))
    .where(
      and(
        isNull(tanks.removedAt),
        eq(tankVersions.usableAsEnemy, true),
        lte(tanks.createdAt, at),
        HIDDEN_TANKS_ARE_ELIGIBLE ? undefined : eq(tanks.hiddenFromPublisherPage, false),
      ),
    )
    .all()
    .filter((row) => row.weekUses > 0);
  if (candidates.length === 0) return false;

  candidates.sort(
    (a, b) =>
      b.weekUses - a.weekUses ||
      b.overall - a.overall ||
      a.createdAt - b.createdAt ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const byTier = new Map<number, typeof candidates>();
  for (const row of candidates) {
    const rows = byTier.get(row.tier) ?? [];
    if (rows.length < perTier) byTier.set(row.tier, [...rows, row]);
  }

  const packId = newId();
  tx.insert(packs).values({ id: packId, kind: WEEKLY_PACK_KIND, week, perTier, builtAt }).run();
  const entries = [...byTier.entries()]
    .sort(([a], [b]) => a - b)
    .flatMap(([tier, rows]) =>
      rows.map((row, index) => ({
        packId,
        tier,
        rank: index + 1,
        tankId: row.id,
        version: row.version,
        name: row.name,
        publisherHandle: row.handle,
        code: row.code,
      })),
    );
  tx.insert(packEntries).values(entries).run();
  return true;
}
