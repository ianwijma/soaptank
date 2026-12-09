import { asc, eq, lte, sql } from 'drizzle-orm';
import { writeTransaction, type Connection } from '../db';
import { newId } from '../ids';
import { logEvent, reportError } from '../monitoring';
import { attemptPurge, PURGE_TIMEOUT_MS, type CachePurge } from '../purge';
import { purgeFailures } from '../schema';

/**
 * Retrying a failed cache purge (docs/backend-security.md, section 7: "A failed purge is retried by
 * a job and reported to the error tracker").
 *
 * 1. **Recorded.** A purge that did not go through (`purgeQuietly`) is written to the data file
 *    (`purge_failures`, migration 0014) by `recordingPurge`, so a restart of the program between the
 *    failure and the retry loses nothing. The row holds the API's own paths and times, nothing else.
 * 2. **Retried by a job.** `bun index.js purge-retry` (`jobs/index.ts`) tries every row that is due.
 *    It is a plain command like the other jobs: the scheduler (a Kubernetes CronJob, every few
 *    minutes) only has to run it. It purges with the same Cloudflare variables as the API.
 * 3. **Bounded backoff.** After the first failure the next try is due `PURGE_RETRY_BASE_MS` later, and
 *    every failed retry doubles the wait up to `PURGE_RETRY_CAP_MS`. After `PURGE_RETRY_MAX_ATTEMPTS`
 *    failed retries the purge is given up on: its row is deleted and that is reported. The short cache
 *    time (60 seconds, a pack a day) is the fallback from then on.
 * 4. **Dropped when it works.** A retry that goes through deletes the row.
 * 5. **Reported.** Every failed retry goes to the log and the error-report hook, as the first failure
 *    did (`cache_purge_failed`, with `attempt`), and giving up is `cache_purge_given_up`.
 *
 * The starting values are UNCONFIRMED: the design asks for a retry by a job and does not give
 * numbers.
 */

/** The wait before the first retry, in milliseconds. UNCONFIRMED. */
export const PURGE_RETRY_BASE_MS = 60_000;
/** The longest wait between two tries. UNCONFIRMED. */
export const PURGE_RETRY_CAP_MS = 60 * 60_000;
/** How many retries are made before the purge is given up on. UNCONFIRMED. */
export const PURGE_RETRY_MAX_ATTEMPTS = 8;
/** How many due rows one run takes, so a run stays short after a long outage. UNCONFIRMED. */
export const PURGE_RETRY_BATCH = 50;

/**
 * The wait after the `failures`-th failure of one purge (the first failure is number 1): the base,
 * doubled for every failure before it, never more than the cap.
 */
export function purgeRetryDelay(failures: number): number {
  return Math.min(PURGE_RETRY_BASE_MS * 2 ** Math.max(0, failures - 1), PURGE_RETRY_CAP_MS);
}

/** Writes down a purge that failed; the first retry is due after the base wait. */
export function recordPurgeFailure(
  connection: Pick<Connection, 'db'>,
  paths: readonly string[],
  now: number,
): void {
  const unique = JSON.stringify([...new Set(paths)]);
  writeTransaction(connection, (tx) => {
    // The same paths already waiting (a purge asked for twice while the cache is down) are one row.
    const waiting = tx
      .select({ id: purgeFailures.id })
      .from(purgeFailures)
      .where(eq(purgeFailures.paths, unique))
      .get();
    if (waiting) return;
    tx.insert(purgeFailures)
      .values({
        id: newId(),
        paths: unique,
        failedAt: now,
        attempts: 0,
        nextAttemptAt: now + purgeRetryDelay(1),
      })
      .run();
  });
}

/**
 * A cache that records its own failures: `purge` is the real one's, `failed` writes the paths to the
 * data file for the job. The program wraps the Cloudflare purge in this once, at start.
 */
export function recordingPurge(
  connection: Pick<Connection, 'db'>,
  inner: CachePurge,
  now: () => number = Date.now,
): CachePurge {
  return {
    purge: (paths) => inner.purge(paths),
    failed: (paths) => recordPurgeFailure(connection, paths, now()),
  };
}

export interface PurgeRetryResult {
  /** Rows that were due and taken up. */
  due: number;
  /** Purges that went through now (their rows are gone). */
  purged: number;
  /** Purges that failed again and wait for a later try. */
  failedAgain: number;
  /** Purges given up on (their rows are gone). */
  gaveUp: number;
  /** Rows still waiting after this run, due or not. */
  waiting: number;
}

/** What goes into a log line: how many paths, never which. */
const pathCount = (paths: readonly string[]) => paths.length;

function readPaths(text: string): string[] | null {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) && value.every((p) => typeof p === 'string') ? value : null;
  } catch {
    return null;
  }
}

/**
 * The job: tries every purge that is due, oldest first, at most `PURGE_RETRY_BATCH` of them. With
 * `purge` null (the variables of the Cloudflare purge are not set) there is nothing to retry with:
 * that is fine while nothing waits, and a failure of the job (which is reported) when something
 * does, so a CronJob that lacks them is seen. Safe to run at any time and any number of times.
 */
export async function retryFailedPurges(
  connection: Pick<Connection, 'db'>,
  purge: CachePurge | null,
  now: number,
  timeoutMs = PURGE_TIMEOUT_MS,
): Promise<PurgeRetryResult> {
  const count = () =>
    connection.db
      .select({ n: sql<number>`count(*)` })
      .from(purgeFailures)
      .get()?.n ?? 0;
  if (purge === null) {
    if (count() > 0)
      throw new Error(
        'Purges are waiting for a retry, but the Cloudflare purge is not set up for this job ' +
          '(it needs the same variables as the API).',
      );
    return { due: 0, purged: 0, failedAgain: 0, gaveUp: 0, waiting: 0 };
  }
  const due = connection.db
    .select()
    .from(purgeFailures)
    .where(lte(purgeFailures.nextAttemptAt, now))
    .orderBy(asc(purgeFailures.nextAttemptAt), asc(purgeFailures.id))
    .limit(PURGE_RETRY_BATCH)
    .all();
  const result: PurgeRetryResult = {
    due: due.length,
    purged: 0,
    failedAgain: 0,
    gaveUp: 0,
    waiting: 0,
  };
  for (const row of due) {
    const paths = readPaths(row.paths);
    if (paths === null) {
      // Not something this program wrote: nothing to retry. Drop it and say so.
      connection.db.delete(purgeFailures).where(eq(purgeFailures.id, row.id)).run();
      reportError('cache_purge_given_up', new Error('the recorded paths cannot be read'), {
        attempts: row.attempts,
      });
      result.gaveUp += 1;
      continue;
    }
    const outcome = await attemptPurge(purge, paths, timeoutMs);
    if (outcome.ok) {
      connection.db.delete(purgeFailures).where(eq(purgeFailures.id, row.id)).run();
      logEvent('info', 'cache_purge_retried', {
        paths: pathCount(paths),
        attempt: row.attempts + 1,
      });
      result.purged += 1;
      continue;
    }
    const attempts = row.attempts + 1;
    reportError('cache_purge_failed', outcome.error, {
      paths: pathCount(paths),
      attempt: attempts,
    });
    if (attempts >= PURGE_RETRY_MAX_ATTEMPTS) {
      connection.db.delete(purgeFailures).where(eq(purgeFailures.id, row.id)).run();
      reportError('cache_purge_given_up', new Error('the purge failed every retry'), {
        paths: pathCount(paths),
        attempts,
      });
      result.gaveUp += 1;
    } else {
      connection.db
        .update(purgeFailures)
        .set({ attempts, nextAttemptAt: now + purgeRetryDelay(attempts + 1) })
        .where(eq(purgeFailures.id, row.id))
        .run();
      result.failedAgain += 1;
    }
  }
  result.waiting = count();
  return result;
}
