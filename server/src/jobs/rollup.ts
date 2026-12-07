import { and, lt, ne, sql } from 'drizzle-orm';
import { writeTransaction, type Connection } from '../db';
import { recentFromDay } from '../routes/tanks';
import { useCounts, useRuns } from '../schema';
import { FUTURE_SKEW_MS, LATE_REPORT_WINDOW_MS } from '../uses';

/**
 * The use roll-up (plan G, "Popularity": two figures, overall use since publication and recent use,
 * the past 30 days). A plain command, run on a schedule (`bun index.js rollup`, `jobs/index.ts`), and
 * safe to run at any time and any number of times: a second run on the same clock changes nothing.
 *
 * The counts are kept by day (`use_counts`). Overall is their sum and recent is the sum of the last
 * 30 days, today included, which is what the public reads work out. Days never stop piling up on
 * their own, so this job keeps exactly the two figures and drops the detail nobody reads:
 *
 * 1. **Folds the days before the recent window.** The rows of every day older than the 30-day
 *    window are added into one row per version and kind, dated `0000-00-00` ("before the window").
 *    The overall figure (a sum over all rows) is the same before and after; the recent figure (days
 *    inside the window) is untouched. The window only ever moves forward, so a folded day never
 *    needs to be unfolded. The weekly pack looks at the last seven days, well inside the window.
 * 2. **Drops the run ids that can no longer be sent again.** A run is taken until 7 days after it
 *    started (`LATE_REPORT_WINDOW_MS`), and a run may claim to have started up to 5 minutes after it
 *    was counted (`FUTURE_SKEW_MS`), so a row counted more than 7 days and 5 minutes ago can be
 *    sent again by nobody: its run is outside the window and would be refused anyway. Run ids are
 *    kept no longer than that (docs/backend-security.md, section 9).
 */

/** The date the days before the recent window are folded into. It is a date to the database. */
export const FOLDED_DAY = '0000-00-00';

export interface RollupResult {
  /** The first day of the recent window, `YYYY-MM-DD`. */
  windowStarts: string;
  /** Day rows added into folded rows. */
  daysFolded: number;
  /** Uses those day rows held. */
  usesFolded: number;
  /** Run ids dropped. */
  runsDropped: number;
}

export function rollUpUses(connection: Pick<Connection, 'db'>, now: number): RollupResult {
  const windowStarts = recentFromDay(now);
  return writeTransaction(connection, (tx) => {
    const old = tx
      .select({ days: sql<number>`count(*)`, uses: sql<number | null>`sum(${useCounts.count})` })
      .from(useCounts)
      .where(and(lt(useCounts.day, windowStarts), ne(useCounts.day, FOLDED_DAY)))
      .get();
    tx.run(sql`
      insert into use_counts (tank_id, version, day, kind, count)
      select tank_id, version, ${FOLDED_DAY}, kind, sum(count)
      from use_counts
      where day < ${windowStarts} and day <> ${FOLDED_DAY}
      group by tank_id, version, kind
      on conflict (tank_id, version, day, kind) do update set count = use_counts.count + excluded.count
    `);
    tx.run(sql`delete from use_counts where day < ${windowStarts} and day <> ${FOLDED_DAY}`);
    const dropped = tx
      .delete(useRuns)
      .where(lt(useRuns.countedAt, now - LATE_REPORT_WINDOW_MS - FUTURE_SKEW_MS))
      .returning({ runId: useRuns.runId })
      .all();
    return {
      windowStarts,
      daysFolded: old?.days ?? 0,
      usesFolded: old?.uses ?? 0,
      runsDropped: dropped.length,
    };
  });
}
