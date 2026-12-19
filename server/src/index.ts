import { createApp } from './app';
import { runBackupCommand } from './backup';
import { cloudflarePurge } from './cloudflare-purge';
import { readConfig } from './config';
import { openDatabase } from './db';
import { JOBS, isJobName } from './jobs';
import { recordingPurge } from './jobs/purge-retry';
import { MAX_FEEDBACK_REQUEST_BYTES, MAX_TANK_REQUEST_BYTES } from './limits';
import { migrateDatabase } from './migrate';
import { recalculateWithRetry } from './stats-recalculation';
import {
  flushErrorReports,
  installErrorReporter,
  logEvent,
  reportError,
  webhookErrorReporter,
  type LogFields,
} from './monitoring';

/** A failure that ends the program: logged as one structured line, reported, then exit code 1. */
async function stopWith(event: string, error: unknown, fields: LogFields = {}): Promise<never> {
  reportError(event, error, fields);
  await flushErrorReports();
  process.exit(1);
}

/** Runs one start-up step; if it throws, the program stops with `startup_failed`. */
async function startupStep<T>(work: () => T): Promise<T> {
  try {
    return work();
  } catch (error) {
    return stopWith('startup_failed', error);
  }
}

// The program: read the environment, open the data file, bring it up to date, serve. Run with
// `bun run server:start` or, in the container, as the bundle `bun run server:build` makes.
// A name after the command (a job, `backup`, `restore`) means the program does not serve, so it
// does not need the login's variables (`readConfig`, `serving`).
const config = await startupStep(() =>
  readConfig(process.env, { serving: process.argv[2] === undefined }),
);
// Failures are only logged unless the maintainer has pointed `SOAPTANK_ERROR_REPORT_URL` somewhere.
if (config.errorReport) installErrorReporter(webhookErrorReporter(config.errorReport));

// `backup` and `restore` are commands of the data file itself (`backup.ts`): they run before the
// file is opened for serving and bring nothing up to date. A restore must find the file closed.
const command = process.argv[2];
if (command === 'backup' || command === 'restore')
  process.exit(
    runBackupCommand(
      command,
      process.argv.slice(3),
      process.env,
      config.databasePath,
      Date.now(),
      () => openDatabase(config.databasePath),
    ),
  );

const connection = await startupStep(() => {
  const opened = openDatabase(config.databasePath);
  try {
    migrateDatabase(opened);
  } catch (error) {
    opened.close();
    throw error;
  }
  return opened;
});

// Cloudflare's purge, only when its two variables are set (and the login's, which bring the API's
// own origin). Without it nothing is purged and nothing is recorded for a retry.
const cloudflare =
  config.cachePurge && config.auth
    ? cloudflarePurge({ ...config.cachePurge, origin: config.auth.apiOrigin })
    : undefined;

// A job name after the command runs that job against the data file instead of serving (see
// `jobs/index.ts`): `bun index.js rollup`. It prints its result as one line of JSON and exits.
const jobName = process.argv[2];
if (jobName !== undefined) {
  if (!isJobName(jobName)) {
    console.error(`Unknown job "${jobName}". The jobs are: ${Object.keys(JOBS).join(', ')}.`);
    connection.close();
    process.exit(2);
  }
  // The file is closed whatever happens, and a close that fails is a failure of the job too (but
  // never hides the first one).
  let failure: { error: unknown } | null = null;
  try {
    // A job may be asynchronous (`purge-retry` calls Cloudflare with the API's own variables).
    const result = await JOBS[jobName]!({
      connection,
      now: Date.now(),
      purge: cloudflare ?? null,
    });
    console.log(JSON.stringify(result));
  } catch (error) {
    failure = { error };
  }
  try {
    connection.close();
  } catch (error) {
    failure ??= { error };
  }
  if (failure) await stopWith('job_failed', failure.error, { job: jobName });
  // A job can report too (`purge-retry` reports each purge that fails again): wait for what is on
  // its way, or the exit would cut it off.
  await flushErrorReports();
  process.exit(0);
}

const server = Bun.serve({
  port: config.port,
  hostname: config.host,
  // No route takes more than a tank and the few fields around it, so a body that declares more
  // is not read at all. A chunked body declares nothing: a route that takes a tank counts it with
  // `tankBodyLimit` (the plan's input limits: size limits on every route that accepts a tank).
  // With the feedback secrets set, a report (a screenshot and two saves) is the largest request.
  maxRequestBodySize: config.feedback
    ? Math.max(MAX_TANK_REQUEST_BYTES, MAX_FEEDBACK_REQUEST_BYTES)
    : MAX_TANK_REQUEST_BYTES,
  fetch: createApp(connection, {
    auth: config.auth,
    ...(config.behindCloudflare === undefined ? {} : { behindCloudflare: config.behindCloudflare }),
    feedback: config.feedback ?? null,
    // Without the two Cloudflare variables nothing is purged (the default). A purge that fails is
    // written to the data file for the `purge-retry` job (`jobs/purge-retry.ts`).
    ...(cloudflare ? { purge: recordingPurge(connection, cloudflare) } : {}),
  }).fetch,
});
logEvent('info', 'listening', { host: server.hostname, port: server.port });

// A stored tier is a cached result of the build: when the stat formulas are newer than the ones a
// row was calculated with, the rows are worked out again, in small batches beside the requests
// (`stats-recalculation.ts`). With nothing behind it costs one indexed look. It stops between two
// batches when the program is told to stop, and the next start takes the rest up.
let stopping = false;
void recalculateWithRetry(connection, { shouldStop: () => stopping }).catch((error) =>
  reportError('stats_recalculation_failed', error),
);

// Kubernetes stops a pod with SIGTERM: finish the requests under way, then close the data file
// so the write-ahead log is folded back in. A report that is still on its way gets a few seconds
// (`flushErrorReports`) before the program ends.
function stop() {
  if (stopping) return;
  stopping = true;
  void server.stop().then(async () => {
    connection.close();
    await flushErrorReports();
    process.exit(0);
  });
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
