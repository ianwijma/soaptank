import type { Connection } from '../db';
import type { CachePurge } from '../purge';
import { retryFailedPurges } from './purge-retry';
import { rollUpUses } from './rollup';
import { buildWeeklyPacks } from './weekly-pack';

/**
 * The scheduled jobs, as plain commands (plan, section 4, "Backend": scheduled jobs are plain
 * commands that can be run again). The program that serves is also the program that runs them:
 *
 *   bun server/src/index.ts <job>        (from source)
 *   bun index.js <job>                   (in the container)
 *
 * With a job name it does that job against the one data file, prints the result as one line of
 * JSON and exits, and does not listen. The scheduler (a Kubernetes CronJob, BE9) is not part of
 * this code; it only has to run the command at the right time. Every job takes the time from the
 * clock, can be run again at any time, and a second run on the same clock changes nothing.
 */
export interface JobContext {
  connection: Connection;
  /** The clock, in milliseconds. A test hands in a fixed one. */
  now: number;
  /**
   * The cache purge the job may use (`purge-retry`): Cloudflare's, when its variables are set, else
   * left out. The other jobs never touch it.
   */
  purge?: CachePurge | null;
}

/** A job may be asynchronous (`purge-retry` calls Cloudflare); the program waits for it. */
export const JOBS: Record<string, (context: JobContext) => unknown> = {
  'weekly-pack': ({ connection, now }) => buildWeeklyPacks(connection, now),
  rollup: ({ connection, now }) => rollUpUses(connection, now),
  'purge-retry': ({ connection, now, purge }) => retryFailedPurges(connection, purge ?? null, now),
};

export const isJobName = (name: string) => Object.hasOwn(JOBS, name);
