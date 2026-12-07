import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { sha256Hex } from './crypto';
import { writeTransaction, type Connection } from './db';
import { MAX_TANK_REQUEST_BYTES } from './limits';
import { tanks, tankVersions, useCounts, useDeviceBuckets, useRuns } from './schema';

/**
 * Counting uses (plan G, "Popularity" and "Use count"; docs/backend-security.md, section 6). A use
 * is a workshop tank being part of someone's run, once per tank per run. The game reports them in
 * batches; this module counts them, and counts nothing twice. Every number a client sends is only
 * a claim, so the limits below are the cheap protections the plan accepts, not proof.
 */

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * How long after a run a report of it is still taken (the late offline report; the table of
 * section 6). UNCONFIRMED starting value: 7 days (decision 16 left the number to the work).
 */
export const LATE_REPORT_WINDOW_MS = 7 * DAY_MS;
/** A run that claims to be this far ahead of the server's clock is refused. UNCONFIRMED. */
export const FUTURE_SKEW_MS = 5 * 60 * 1000;

/** Use reports one device may send in an hour (section 6). UNCONFIRMED starting value. */
export const DEVICE_LIMIT = { limit: 60, windowMs: HOUR_MS } as const;

/**
 * The size of one report. UNCONFIRMED starting values: a run has the enemy sources switched on for
 * it (a weekly pack is up to 60 tanks, 80 with tiers 7 and 8) and the player's tank, so a run holds
 * up to 100 uses; a batch is the runs of a player's offline time. The program's own ceiling on any
 * body (`index.ts`, the longest tank code and a little more, about 14 KiB) is the byte limit, so a
 * report of 22-character ids fits about 200 uses: a client with more sends more reports.
 */
export const MAX_RUNS_PER_REPORT = 20;
export const MAX_USES_PER_RUN = 100;
export const MAX_USES_PER_REPORT = 200;
export const MAX_USE_REPORT_BYTES = MAX_TANK_REQUEST_BYTES;

export const USE_KINDS = ['chosen', 'pack'] as const;
export type UseKind = (typeof USE_KINDS)[number];

export interface ReportedUse {
  tank: string;
  version: number;
  kind: UseKind;
}
export interface ReportedRun {
  /** The run's own unique id, made by the game when the run starts. */
  run: string;
  /** When the run started, in milliseconds since 1970, as the game's clock says. */
  ranAt: number;
  uses: ReportedUse[];
}

export interface CountResult {
  /** Uses counted now. */
  counted: number;
  /** Uses of a run and a tank that were counted already: sent again, counted once. */
  duplicates: number;
  /** Uses left out: a run outside the late-report window, a tank or version that is not there. */
  ignored: number;
}

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Whether a run's claimed start is inside the window the server takes reports in. */
export function runInWindow(ranAt: number, now: number): boolean {
  return ranAt >= now - LATE_REPORT_WINDOW_MS && ranAt <= now + FUTURE_SKEW_MS;
}

/**
 * Counts a batch in one transaction. A use counts when the run is inside the window, the tank is
 * published and not removed, the version exists, and this run has not counted this tank before. The
 * count is dated by the day of this report, not by the day the client claims, so a claim can move
 * a use only inside the late-report window and never into another day's figures.
 */
export function countUses(
  connection: Pick<Connection, 'db'>,
  runs: readonly ReportedRun[],
  now: number,
): CountResult {
  const result: CountResult = { counted: 0, duplicates: 0, ignored: 0 };
  const day = dayOf(now);
  writeTransaction(connection, (tx) => {
    for (const run of runs) {
      if (!runInWindow(run.ranAt, now)) {
        result.ignored += run.uses.length;
        continue;
      }
      for (const use of run.uses) {
        const exists = tx
          .select({ one: sql<number>`1` })
          .from(tankVersions)
          .innerJoin(tanks, eq(tanks.id, tankVersions.tankId))
          .where(
            and(
              eq(tankVersions.tankId, use.tank),
              eq(tankVersions.version, use.version),
              isNull(tanks.removedAt),
            ),
          )
          .get();
        if (!exists) {
          result.ignored += 1;
          continue;
        }
        const first = tx
          .insert(useRuns)
          .values({
            runId: run.run,
            tankId: use.tank,
            version: use.version,
            kind: use.kind,
            countedAt: now,
          })
          .onConflictDoNothing()
          .returning({ runId: useRuns.runId })
          .all();
        if (first.length === 0) {
          result.duplicates += 1;
          continue;
        }
        tx.insert(useCounts)
          .values({ tankId: use.tank, version: use.version, day, kind: use.kind, count: 1 })
          .onConflictDoUpdate({
            target: [useCounts.tankId, useCounts.version, useCounts.day, useCounts.kind],
            set: { count: sql`${useCounts.count} + 1` },
          })
          .run();
        result.counted += 1;
      }
    }
  });
  return result;
}

export interface DeviceVerdict {
  allowed: boolean;
  /** When refused: whole seconds to the end of the hour, for `Retry-After`. */
  retryAfterSeconds: number;
}

/**
 * Counts one report of a device against its hourly limit (section 6: counters of a device live in
 * the database, in time buckets that are dropped once a day is over). The id is hashed before it
 * is kept. A refused report adds nothing, so a device that is over its limit is not held there by
 * its own retries.
 */
export function takeDeviceSlot(
  connection: Pick<Connection, 'db'>,
  device: string,
  now: number,
): DeviceVerdict {
  const bucket = Math.floor(now / HOUR_MS) * HOUR_MS;
  const retryAfterSeconds = Math.max(1, Math.ceil((bucket + HOUR_MS - now) / 1000));
  const key = sha256Hex(device);
  return writeTransaction(connection, (tx) => {
    tx.delete(useDeviceBuckets)
      .where(lt(useDeviceBuckets.bucket, now - DAY_MS))
      .run();
    const row = tx
      .select()
      .from(useDeviceBuckets)
      .where(and(eq(useDeviceBuckets.deviceHash, key), eq(useDeviceBuckets.bucket, bucket)))
      .get();
    if (row && row.count >= DEVICE_LIMIT.limit) return { allowed: false, retryAfterSeconds };
    tx.insert(useDeviceBuckets)
      .values({ deviceHash: key, bucket, count: 1 })
      .onConflictDoUpdate({
        target: [useDeviceBuckets.deviceHash, useDeviceBuckets.bucket],
        set: { count: sql`${useDeviceBuckets.count} + 1` },
      })
      .run();
    return { allowed: true, retryAfterSeconds: 0 };
  });
}
