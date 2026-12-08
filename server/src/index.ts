import { createApp } from './app';
import { runBackupCommand } from './backup';
import { readConfig } from './config';
import { openDatabase } from './db';
import { JOBS, isJobName } from './jobs';
import { MAX_TANK_REQUEST_BYTES } from './limits';
import { migrateDatabase } from './migrate';

// The program: read the environment, open the data file, bring it up to date, serve. Run with
// `bun run server:start` or, in the container, as the bundle `bun run server:build` makes.
const config = readConfig();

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

const connection = openDatabase(config.databasePath);
migrateDatabase(connection);

// A job name after the command runs that job against the data file instead of serving (see
// `jobs/index.ts`): `bun index.js rollup`. It prints its result as one line of JSON and exits.
const jobName = process.argv[2];
if (jobName !== undefined) {
  if (!isJobName(jobName)) {
    console.error(`Unknown job "${jobName}". The jobs are: ${Object.keys(JOBS).join(', ')}.`);
    connection.close();
    process.exit(2);
  }
  try {
    console.log(JSON.stringify(JOBS[jobName]!({ connection, now: Date.now() })));
  } finally {
    connection.close();
  }
  process.exit(0);
}

const server = Bun.serve({
  port: config.port,
  hostname: config.host,
  // No route takes more than a tank and the few fields around it, so a body that declares more
  // is not read at all. A chunked body declares nothing: a route that takes a tank counts it with
  // `tankBodyLimit` (the plan's input limits: size limits on every route that accepts a tank).
  maxRequestBodySize: MAX_TANK_REQUEST_BYTES,
  fetch: createApp(connection, { auth: config.auth }).fetch,
});
console.log(`Soap Tank backend listening on ${server.hostname}:${server.port}`);

// Kubernetes stops a pod with SIGTERM: finish the requests under way, then close the data file
// so the write-ahead log is folded back in.
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  void server.stop().then(() => {
    connection.close();
    process.exit(0);
  });
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
