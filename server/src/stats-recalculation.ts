import { and, asc, eq, lt, sql } from 'drizzle-orm';
import { STAT_FORMULA_VERSION } from '../../src/game/simulation/tank-stats';
import { writeTransaction, type Connection } from './db';
import { logEvent, reportError } from './monitoring';
import { tankVersions } from './schema';
import { calculateStoredStats, type RoleStats } from './tank-submission';

/**
 * The stored tier of a tank is a cached result of its build (plan, workstream G, "Stats": "The tier
 * it stores for filtering is a cached result, recalculated when the formulas change").
 *
 * What is cached is `tier`, `stats` and `stats_version` of a `tank_versions` row, and each row says
 * which formula version it was calculated with. When the program starts with a formula version
 * higher than a row's, `recalculateStaleStats` works that row out again from its stored code with
 * the same function a publish uses (`calculateStoredStats`) and writes the new version into it.
 * Nothing else about a version changes (the table's trigger allows no other column to).
 *
 * - **Once per version, and safe to stop.** A row that is done has the new version, so it is not
 *   selected again; one that is not done is selected by the next run. Each batch is its own short
 *   write transaction, so a stop between two batches (or a crash in one) loses nothing.
 * - **Cheap when there is nothing to do.** Whether any row is behind is one indexed look
 *   (`tank_versions_stats_version_idx`), so a normal start does no recalculation.
 * - **Does not hold requests.** The work is done in batches of a few dozen milliseconds, with a
 *   turn for the server between them; the calculation runs outside the write lock, which a batch
 *   takes only to write its rows.
 * - **Counts only in the log.** No code, name or id is written.
 *
 * Every version of every tank is done, a removed tank's and an old version's too: a version is fixed
 * for good and its stats follow the current formulas (plan, "Versions"), and a restore must find
 * the tank as the formulas now see it. A pack's own copy (`pack_entries`) is not a cached result,
 * it is the tank as it was that week, and is left alone.
 */

/** The formulas a recalculation brings the stored results up to. A test hands in its own. */
export interface StatsFormulas {
  /** The formula version the results are calculated with (`STAT_FORMULA_VERSION`). */
  version: number;
  /** The tier and the stats of a stored code, or null when it no longer calculates. */
  calculate(code: string): { tier: number; stats: RoleStats } | null;
}

export const CURRENT_FORMULAS: StatsFormulas = {
  version: STAT_FORMULA_VERSION,
  calculate: calculateStoredStats,
};

/** At most this many versions in a batch (UNCONFIRMED starting value). */
export const RECALCULATION_BATCH = 100;
/** A batch stops reading new versions after this long, in milliseconds (UNCONFIRMED starting value). */
export const RECALCULATION_BATCH_MS = 50;

export interface RecalculationOptions {
  formulas?: StatsFormulas;
  batchSize?: number;
  batchMs?: number;
  /** Gives the server a turn between two batches. The default waits for the next turn of the loop. */
  pause?: () => Promise<void>;
  /** Asked before each batch: true ends the run there (the program is stopping). */
  shouldStop?: () => boolean;
  /** The clock for the run's duration, in milliseconds. */
  clock?: () => number;
}

export interface RecalculationResult {
  /** The formula version the run brought the results up to. */
  version: number;
  /** Versions whose result was worked out again and stored. */
  recalculated: number;
  /** Of those, the ones whose tier is another than before. */
  tierChanged: number;
  /** Versions whose code does not calculate: they keep their result and their old version. */
  failed: number;
  /** The run ended before it had been through every version (the program was stopping). */
  interrupted: boolean;
}

/** Whether any stored result was calculated with an older formula version than `version`. */
export function hasStaleStats(connection: Pick<Connection, 'db'>, version: number): boolean {
  return (
    connection.db
      .select({ one: sql<number>`1` })
      .from(tankVersions)
      .where(lt(tankVersions.statsVersion, version))
      .limit(1)
      .get() !== undefined
  );
}

const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The table's own rule for a stored tier (`tank_versions_tier_known`): a whole number from 1 to 8. */
const isStorableTier = (tier: unknown): tier is number =>
  typeof tier === 'number' && Number.isInteger(tier) && tier >= 1 && tier <= 8;

/**
 * Brings every stored result calculated with an older formula version up to `formulas.version`.
 * Does nothing, and costs one indexed look, when none is. Never throws for a tank: one that does
 * not calculate is counted and left as it is. A failure of the database ends the run with that
 * error; nothing of a batch that failed is kept, and the next run takes it up again.
 */
export async function recalculateStaleStats(
  connection: Connection,
  options: RecalculationOptions = {},
): Promise<RecalculationResult> {
  const formulas = options.formulas ?? CURRENT_FORMULAS;
  const batchSize = options.batchSize ?? RECALCULATION_BATCH;
  const batchMs = options.batchMs ?? RECALCULATION_BATCH_MS;
  const pause = options.pause ?? nextTurn;
  const clock = options.clock ?? Date.now;
  const result: RecalculationResult = {
    version: formulas.version,
    recalculated: 0,
    tierChanged: 0,
    failed: 0,
    interrupted: false,
  };
  if (!hasStaleStats(connection, formulas.version)) return result;

  const started = clock();
  logEvent('info', 'stats_recalculation_started', { formulaVersion: formulas.version });
  // A run goes through the table once, by key, so a version that does not calculate (and keeps its
  // old formula version) is passed once and not read again.
  let after: { tankId: string; version: number } | null = null;
  for (;;) {
    if (options.shouldStop?.()) {
      result.interrupted = true;
      break;
    }
    const batchStarted = clock();
    const behind = connection.db
      .select({
        tankId: tankVersions.tankId,
        version: tankVersions.version,
        code: tankVersions.code,
        tier: tankVersions.tier,
      })
      .from(tankVersions)
      .where(
        and(
          lt(tankVersions.statsVersion, formulas.version),
          after
            ? sql`(${tankVersions.tankId}, ${tankVersions.version}) > (${after.tankId}, ${after.version})`
            : undefined,
        ),
      )
      .orderBy(asc(tankVersions.tankId), asc(tankVersions.version))
      .limit(batchSize)
      .all();
    if (behind.length === 0) break;

    // The work is done outside the write lock; the batch takes the lock to write what it made.
    const done: {
      tankId: string;
      version: number;
      tier: number;
      stats: string;
      moved: boolean;
    }[] = [];
    let failed = 0;
    let looked = 0;
    for (const row of behind) {
      looked++;
      after = { tankId: row.tankId, version: row.version };
      let calculated: ReturnType<StatsFormulas['calculate']> = null;
      try {
        calculated = formulas.calculate(row.code);
      } catch {
        // A build that cannot be calculated is a failed tank, never a failed run.
      }
      // A tier the table would refuse (or store as something that is no tier) is no result either:
      // the formulas gave a number the rest of the program cannot use.
      if (calculated && !isStorableTier(calculated.tier)) calculated = null;
      if (calculated)
        done.push({
          tankId: row.tankId,
          version: row.version,
          tier: calculated.tier,
          stats: JSON.stringify(calculated.stats),
          moved: calculated.tier !== row.tier,
        });
      else failed++;
      // A batch of huge builds does not hold on for long: the rest comes in the next one.
      if (clock() - batchStarted > batchMs) break;
    }
    // The rows were read at one moment; `statsVersion < version` is asked again as they are written,
    // so a row another program (a second pod) did meanwhile is not counted or changed twice.
    const written = writeTransaction(connection, (tx) => {
      const count = { recalculated: 0, tierChanged: 0 };
      for (const row of done) {
        const changes = tx
          .update(tankVersions)
          .set({ tier: row.tier, stats: row.stats, statsVersion: formulas.version })
          .where(
            and(
              eq(tankVersions.tankId, row.tankId),
              eq(tankVersions.version, row.version),
              lt(tankVersions.statsVersion, formulas.version),
            ),
          )
          .returning({ version: tankVersions.version })
          .all().length;
        count.recalculated += changes;
        if (changes > 0 && row.moved) count.tierChanged++;
      }
      return count;
    });
    result.recalculated += written.recalculated;
    result.tierChanged += written.tierChanged;
    result.failed += failed;
    // A short batch that was read to its end is the last one.
    if (looked === behind.length && behind.length < batchSize) break;
    await pause();
  }
  logEvent(result.failed > 0 ? 'warn' : 'info', 'stats_recalculated', {
    formulaVersion: formulas.version,
    recalculated: result.recalculated,
    tierChanged: result.tierChanged,
    failed: result.failed,
    interrupted: result.interrupted,
    ms: clock() - started,
  });
  return result;
}

/** How long to wait before a run is tried again after the data file failed it (UNCONFIRMED). */
export const RECALCULATION_RETRY_MS = 30_000;
/** How many times a run is tried in all; each wait is twice the one before (UNCONFIRMED). */
export const RECALCULATION_ATTEMPTS = 5;

/**
 * The run the program starts with: `recalculateStaleStats`, tried again after a wait when the data
 * file itself failed it (another program held the write lock for longer than the wait for it, for
 * instance, as a scheduled job can), so that stale tiers do not stay for the whole life of the
 * process. Each failure is reported. Gives the result, or null when it gave up or was stopped.
 */
export async function recalculateWithRetry(
  connection: Connection,
  options: RecalculationOptions & {
    attempts?: number;
    retryMs?: number;
    wait?: (ms: number) => Promise<void>;
  } = {},
): Promise<RecalculationResult | null> {
  const attempts = options.attempts ?? RECALCULATION_ATTEMPTS;
  const retryMs = options.retryMs ?? RECALCULATION_RETRY_MS;
  const wait =
    options.wait ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        // A wait never keeps the program alive.
        const timer = setTimeout(resolve, ms);
        timer.unref?.();
      }));
  for (let attempt = 1; ; attempt++) {
    try {
      return await recalculateStaleStats(connection, options);
    } catch (error) {
      reportError('stats_recalculation_failed', error, { attempt });
      if (attempt >= attempts || options.shouldStop?.()) return null;
      await wait(retryMs * 2 ** (attempt - 1));
      if (options.shouldStop?.()) return null;
    }
  }
}
