import { createApp } from './app';
import { readConfig } from './config';
import { openDatabase } from './db';
import { migrateDatabase } from './migrate';

// The program: read the environment, open the data file, bring it up to date, serve. Run with
// `bun run server:start` or, in the container, as the bundle `bun run server:build` makes.
const config = readConfig();
const connection = openDatabase(config.databasePath);
migrateDatabase(connection);
const server = Bun.serve({
  port: config.port,
  hostname: config.host,
  fetch: createApp(connection).fetch,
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
