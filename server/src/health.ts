import { databaseAnswers, type Connection } from './db';
import { logEvent } from './monitoring';
import { knownMigrationCount } from './migrate';

/**
 * What `GET /healthz` asks of the database (plan BE8: "`/healthz` checks the database"). Two things,
 * both cheap enough for a probe every few seconds:
 *
 * 1. the file answers a query (a file that is gone, locked for good or unreadable does not);
 * 2. it has run exactly the migrations this program knows. A data file from before an update, or
 *    from a newer program (an image rolled back after a migration), is not one this program can
 *    serve, and the pod should not be sent traffic. The program migrates at start, so this is
 *    true for a healthy pod.
 *
 * The answer to a probe says only `ok` or `database unavailable`; what was wrong goes to the log,
 * once each time the state changes (a probe every ten seconds would otherwise fill it). The failure
 * is an `error` line, so it also reaches the error-report hook (`logEvent` hands every `error`
 * line on), once per change, and the hook's own limit applies on top.
 */
export interface Health {
  ok: boolean;
  /** What is wrong, for the log. */
  problem?: string;
}

export function databaseHealth(connection: Pick<Connection, 'sqlite'>): Health {
  if (!databaseAnswers(connection)) return { ok: false, problem: 'the database does not answer' };
  try {
    const row = connection.sqlite.query('select count(*) as n from __drizzle_migrations').get() as {
      n: number;
    };
    if (row.n !== knownMigrationCount())
      return {
        ok: false,
        problem: `the database has run ${row.n} migrations and this program has ${knownMigrationCount()}`,
      };
  } catch {
    return { ok: false, problem: 'the migrations of the database cannot be read' };
  }
  return { ok: true };
}

/** One state per app, so a log line is written when it changes and not on every probe. */
export function healthWatcher(connection: Pick<Connection, 'sqlite'>) {
  let lastOk = true;
  return (): boolean => {
    const health = databaseHealth(connection);
    if (health.ok !== lastOk) {
      lastOk = health.ok;
      logEvent(health.ok ? 'info' : 'error', health.ok ? 'healthz_recovered' : 'healthz_failed', {
        problem: health.problem,
      });
    }
    return health.ok;
  };
}
