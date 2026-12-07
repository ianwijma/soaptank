import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app';
import { openDatabase, type Connection } from '../src/db';

/** A database that lives only as long as the test: in memory, closed by `close`. */
export function throwawayDatabase(): Connection {
  return openDatabase(':memory:');
}

/** An app on a throwaway database. */
export function throwawayApp() {
  const connection = throwawayDatabase();
  return { app: createApp(connection), connection };
}

/** A fresh directory for a test that needs a real file; `remove` deletes it. */
export function throwawayDirectory() {
  const path = mkdtempSync(join(tmpdir(), 'soaptank-server-'));
  return { path, remove: () => rmSync(path, { recursive: true, force: true }) };
}
