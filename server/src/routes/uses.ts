import { Hono, type Context } from 'hono';
import { AddressCounters, addressOf } from '../auth/address-limit';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { tankBodyLimit } from '../limits';
import { readJsonObject } from '../json-body';
import { actorOf, can } from '../permissions';
import {
  MAX_RUNS_PER_REPORT,
  MAX_USES_PER_REPORT,
  MAX_USES_PER_RUN,
  MAX_USE_REPORT_BYTES,
  USE_KINDS,
  countUses,
  takeDeviceSlot,
  type ReportedRun,
  type UseKind,
} from '../uses';
import { readSession, type SessionEnv } from './session';

/**
 * Use counts (plan G, "Use count"; docs/backend-security.md, sections 4 and 6):
 *
 * `POST /uses` with `{ device, runs: [{ run, ranAt, uses: [{ tank, version, kind }] }] }`
 *
 * - **No login needed.** Anybody may send use counts. A request that happens to carry a session of
 *   a banned account is answered like any other but counts nothing (decision 87, "ideally not":
 *   only a logged-in banned player can be told apart; UNCONFIRMED reading). The route reads the
 *   session but never refuses for the lack of one, so it cannot use `requireAction`.
 * - **From the game's origin only**, like every address that changes something (`./private.ts`
 *   covers `/uses`): the origin check, JSON only, never cached.
 * - **A run counts a tank once.** The run's own id and the tank are the key: sending a run again,
 *   or the same tank twice in a run, counts nothing more. A run counts per version, as the plan
 *   says, and as `chosen` (the player picked the tank) or `pack` (it came inside a pack).
 * - **Late reports.** A run is taken until 7 days after it started; one that claims to be in the
 *   future is not.
 * - **Limits.** Per address in memory only (300 an hour, never written down, decision 80) and per
 *   device in the database (60 an hour); both count reports, not uses. A refusal is `429` with
 *   `Retry-After`. The size of a report is bounded in runs, uses and bytes.
 *
 * The answer is `200 { counted, duplicates, ignored }` and says nothing about why a use was
 * ignored (a removed tank, an unknown version and a late run look alike).
 */
export interface UseRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Run and device ids are made by the game as random text, so a short one is not one of its. */
const RANDOM_ID = /^[A-Za-z0-9_-]{16,64}$/;

class BadReport extends Error {}

/** Reads the batch strictly: anything wrong refuses the whole report, nothing is trimmed. */
function readRuns(value: unknown): ReportedRun[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_RUNS_PER_REPORT)
    throw new BadReport(`runs is a list of 1 to ${MAX_RUNS_PER_REPORT} runs.`);
  let total = 0;
  return value.map((raw: unknown) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
      throw new BadReport('A run is an object.');
    const run = raw as Record<string, unknown>;
    for (const name of Object.keys(run))
      if (!['run', 'ranAt', 'uses'].includes(name))
        throw new BadReport(`"${name}" is not a field of a run.`);
    if (typeof run.run !== 'string' || !RANDOM_ID.test(run.run))
      throw new BadReport('run is the id of the run: 16 to 64 letters, digits, - and _.');
    if (typeof run.ranAt !== 'number' || !Number.isSafeInteger(run.ranAt) || run.ranAt < 0)
      throw new BadReport('ranAt is the start of the run in whole milliseconds since 1970.');
    if (!Array.isArray(run.uses) || run.uses.length === 0 || run.uses.length > MAX_USES_PER_RUN)
      throw new BadReport(`uses is a list of 1 to ${MAX_USES_PER_RUN} uses.`);
    total += run.uses.length;
    if (total > MAX_USES_PER_REPORT)
      throw new BadReport(`A report holds at most ${MAX_USES_PER_REPORT} uses.`);
    const uses = run.uses.map((rawUse: unknown) => {
      if (typeof rawUse !== 'object' || rawUse === null || Array.isArray(rawUse))
        throw new BadReport('A use is an object.');
      const use = rawUse as Record<string, unknown>;
      for (const name of Object.keys(use))
        if (!['tank', 'version', 'kind'].includes(name))
          throw new BadReport(`"${name}" is not a field of a use.`);
      if (typeof use.tank !== 'string' || !ID.test(use.tank))
        throw new BadReport('tank is the id of a tank.');
      if (typeof use.version !== 'number' || !Number.isSafeInteger(use.version) || use.version < 1)
        throw new BadReport('version is a whole number from 1.');
      if (typeof use.kind !== 'string' || !(USE_KINDS as readonly string[]).includes(use.kind))
        throw new BadReport(`kind is one of ${USE_KINDS.join(', ')}.`);
      return { tank: use.tank, version: use.version, kind: use.kind as UseKind };
    });
    return { run: run.run, ranAt: run.ranAt, uses };
  });
}

export function useRoutes(
  connection: Connection,
  counters: AddressCounters,
  options: UseRoutesOptions = {},
) {
  const now = options.now ?? Date.now;
  const routes = new Hono<SessionEnv>();
  // Without a login configured the guard answers 503 before this runs.
  const auth = options.auth;
  if (!auth) return routes;

  const tooMany = (c: Context, retryAfterSeconds: number) =>
    c.json({ error: 'too_many_reports', retryAfterSeconds }, 429, {
      'Retry-After': String(retryAfterSeconds),
    });

  routes.post(
    '/uses',
    // The address first, before the session is read (reading it can write): it costs nothing and
    // is the coarsest limit (memory only, decision 80).
    async (c, next) => {
      const address = counters.hit('useReport', addressOf(c, auth.behindCloudflare), now());
      if (!address.allowed) return tooMany(c, address.retryAfterSeconds);
      await next();
    },
    readSession(connection, now, auth.gameOrigin),
    tankBodyLimit(MAX_USE_REPORT_BYTES),
    async (c) => {
      const read = await readJsonObject(c, ['device', 'runs']);
      if (!read.ok) return read.response;
      const { device, runs: rawRuns } = read.body;
      if (typeof device !== 'string' || !RANDOM_ID.test(device))
        return c.json(
          {
            error: 'bad_report',
            message: 'device is the id of the device: 16 to 64 letters, digits, - and _.',
          },
          400,
        );
      let runs: ReportedRun[];
      try {
        runs = readRuns(rawRuns);
      } catch (error) {
        if (!(error instanceof BadReport)) throw error;
        return c.json({ error: 'bad_report', message: error.message }, 400);
      }

      const slot = takeDeviceSlot(connection, device, now());
      if (!slot.allowed) return tooMany(c, slot.retryAfterSeconds);

      // A banned account that is logged in counts nothing (decision 87). Everyone else, with a
      // session or without, is counted.
      const session = c.get('session');
      if (session) {
        const actor = actorOf(session, auth.ownerDiscordId, now());
        if (!can(actor, 'send_use_counts')) {
          const ignored = runs.reduce((n, run) => n + run.uses.length, 0);
          return c.json({ counted: 0, duplicates: 0, ignored });
        }
      }
      return c.json(countUses(connection, runs, now()));
    },
  );

  return routes;
}
