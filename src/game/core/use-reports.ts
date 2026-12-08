import { isWorkshopId } from './workshop-api';
import { subscriptionTankId, type Subscription } from './subscriptions';
import type { TankDesign } from './types';

/**
 * Counting uses, the game's half (plan, workstream G, "Use count"; the server half is
 * `server/src/uses.ts`). A use is a workshop tank being part of someone's run, once per tank per
 * run: as an enemy source switched on when the run starts, and as the player's tank when it is
 * taken on an upgrade screen. The game tells the workshop, in batches, and never lets the report
 * touch the game: nothing here reads or changes a rule or a random number.
 *
 * Pure: no storage, no network, no clock. `../services/use-reports.ts` keeps the state and sends it.
 */

/** Chosen by the player, or came inside a weekly pack (the server counts the two apart). */
export type UseKind = 'chosen' | 'pack';
export const USE_KINDS: readonly UseKind[] = ['chosen', 'pack'];

export interface ReportedUse {
  tank: string;
  version: number;
  kind: UseKind;
}

/** One run as the server takes it: the run's own id, when it started, and its uses so far. */
export interface RunUses {
  run: string;
  ranAt: number;
  uses: ReportedUse[];
}

/**
 * The server's limits on a report (`server/src/uses.ts`; the game keeps its reports inside them).
 * `MAX_BODY_CHARS` stays well under the program's own ceiling of the longest tank code and a little
 * more.
 */
export const MAX_RUNS_PER_REPORT = 20;
export const MAX_USES_PER_RUN = 100;
export const MAX_USES_PER_REPORT = 200;
export const MAX_BODY_CHARS = 8000;

/**
 * How long after a run starts the server still takes a report of it: 7 days (UNCONFIRMED, the
 * server's value). The game stops sending a run a little before, so a report on its way when the
 * window closes is not wasted: UNCONFIRMED margin of 1 hour.
 */
export const LATE_REPORT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const SEND_MARGIN_MS = 60 * 60 * 1000;
/** A run that starts this far ahead of the clock is not sent (the server's skew is 5 minutes). */
export const FUTURE_SKEW_MS = 5 * 60 * 1000;
/** The most runs kept waiting to be sent (UNCONFIRMED): the oldest give way. */
export const PENDING_RUNS_MAX = 200;

const RANDOM_ID = /^[A-Za-z0-9_-]{16,64}$/;
const WEEK = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a run's start is still inside the window the game sends a report in. */
export function inSendWindow(ranAt: number, now: number): boolean {
  return ranAt >= now - (LATE_REPORT_WINDOW_MS - SEND_MARGIN_MS) && ranAt <= now + FUTURE_SKEW_MS;
}

/** The week a subscription came in with, when it was added as part of a weekly pack (row G12). */
export function packOf(subscription: Subscription): string | null {
  return subscription.pack && WEEK.test(subscription.pack) ? subscription.pack : null;
}

/** A tank that came inside a pack counts as `pack`; every other one counts as `chosen`. */
export function useKindOf(subscription: Subscription): UseKind {
  return packOf(subscription) ? 'pack' : 'chosen';
}

/**
 * The uses of these designs: one for each that is a subscribed workshop tank, at the version the
 * player holds. Everything else (the built-in tanks, the player's own, a copy) is left out: only a
 * workshop tank is counted. A tank once, the first of them.
 */
export function usesOfDesigns(
  designs: readonly Pick<TankDesign, 'id'>[],
  subscriptions: readonly Subscription[],
): ReportedUse[] {
  const byTank = new Map(subscriptions.map((held) => [subscriptionTankId(held.id), held] as const));
  const seen = new Set<string>();
  const uses: ReportedUse[] = [];
  for (const design of designs) {
    const held = byTank.get(design.id);
    if (!held || seen.has(held.id)) continue;
    seen.add(held.id);
    uses.push({ tank: held.id, version: held.version, kind: useKindOf(held) });
  }
  return uses;
}

/**
 * The run with more uses: a tank the run counted already is not counted again, at any version
 * (the server counts a tank once per run). The same object when nothing is new.
 */
export function withUses(run: RunUses, more: readonly ReportedUse[]): RunUses {
  const known = new Set(run.uses.map((use) => use.tank));
  const added: ReportedUse[] = [];
  for (const use of more) {
    if (known.has(use.tank)) continue;
    known.add(use.tank);
    added.push(use);
  }
  return added.length === 0 ? run : { ...run, uses: [...run.uses, ...added] };
}

/** A made-up id of the right form for a test, or a stored one read back. */
export function isRandomId(value: unknown): value is string {
  return typeof value === 'string' && RANDOM_ID.test(value);
}

function validUse(value: unknown): ReportedUse | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { tank, version, kind } = value as Record<string, unknown>;
  if (!isWorkshopId(tank) || !Number.isSafeInteger(version) || (version as number) < 1) return null;
  if (!USE_KINDS.includes(kind as UseKind)) return null;
  return { tank, version: version as number, kind: kind as UseKind };
}

/**
 * A run the game keeps: its uses only ever grow, and `sent` of them (the first ones) have been
 * taken by the server. What is left is sent again and again, safely, until the server says it has
 * it: the server counts a run and a tank once.
 */
export interface KeptRun extends RunUses {
  sent: number;
}

/** A stored run read back; null when it is not one. A tank once, the first. */
export function validRun(value: unknown): KeptRun | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { run, ranAt, uses, sent } = value as Record<string, unknown>;
  if (!isRandomId(run) || !Number.isSafeInteger(ranAt) || (ranAt as number) < 0) return null;
  if (!Array.isArray(uses)) return null;
  const kept: ReportedUse[] = [];
  const seen = new Set<string>();
  for (const entry of uses) {
    const use = validUse(entry);
    if (!use || seen.has(use.tank)) continue;
    seen.add(use.tank);
    kept.push(use);
  }
  const done = Number.isSafeInteger(sent) ? Math.min(Math.max(sent as number, 0), kept.length) : 0;
  return { run, ranAt: ranAt as number, uses: kept, sent: done };
}

/** A stored list of runs: the well-formed ones, once per run id, at most `PENDING_RUNS_MAX`. */
export function validRuns(value: unknown): KeptRun[] {
  if (!Array.isArray(value)) return [];
  const byRun = new Map<string, KeptRun>();
  for (const entry of value) {
    const run = validRun(entry);
    if (run && !byRun.has(run.run)) byRun.set(run.run, run);
  }
  return [...byRun.values()].slice(-PENDING_RUNS_MAX);
}

/** The runs with the part of each the server has not taken yet; a run with nothing left is left out. */
export function unsentRuns(runs: readonly KeptRun[]): RunUses[] {
  return runs
    .map((run) => ({ run: run.run, ranAt: run.ranAt, uses: run.uses.slice(run.sent) }))
    .filter((run) => run.uses.length > 0);
}

/**
 * The runs worth keeping: only while the server would still take them, and then the run each profile
 * may still add to (`live`) or one with something left to send.
 */
export function pruneRuns(
  runs: readonly KeptRun[],
  live: ReadonlySet<string>,
  now: number,
): KeptRun[] {
  return runs
    .filter(
      (run) =>
        now - run.ranAt < LATE_REPORT_WINDOW_MS &&
        (live.has(run.run) || run.sent < run.uses.length),
    )
    .slice(-PENDING_RUNS_MAX);
}

export interface UseReport {
  device: string;
  runs: { run: string; ranAt: number; uses: ReportedUse[] }[];
}

/**
 * The requests that send these runs: each stays inside the server's limits (runs, uses and bytes).
 * A run with no use is not sent, and a run outside the window is left out (the server would not
 * count it). A run with more uses than one entry may hold goes in several entries of the same
 * run id; the server counts a tank once per run whatever the entry.
 */
export function reportsFor(device: string, runs: readonly RunUses[], now: number): UseReport[] {
  const reports: UseReport[] = [];
  const base = JSON.stringify({ device, runs: [] }).length;
  // The report being filled, with the uses and characters it holds.
  let report: UseReport = { device, runs: [] };
  let uses = 0;
  let size = base;
  const finish = () => {
    if (report.runs.length > 0) reports.push(report);
    report = { device, runs: [] };
    uses = 0;
    size = base;
  };
  for (const run of runs) {
    if (!inSendWindow(run.ranAt, now)) continue;
    const head = JSON.stringify({ run: run.run, ranAt: run.ranAt, uses: [] }).length + 1;
    for (let start = 0; start < run.uses.length; start += MAX_USES_PER_RUN) {
      let rest = run.uses.slice(start, start + MAX_USES_PER_RUN);
      while (rest.length > 0) {
        if (report.runs.length >= MAX_RUNS_PER_REPORT || uses >= MAX_USES_PER_REPORT) finish();
        // Take as many uses as fit the report's runs, uses and characters.
        let take = 0;
        let chars = size + head;
        while (take < rest.length && uses + take < MAX_USES_PER_REPORT) {
          const next = JSON.stringify(rest[take]).length + 1;
          if (chars + next > MAX_BODY_CHARS) break;
          chars += next;
          take++;
        }
        if (take === 0) {
          // Not one use fits the rest of this report: start another. In an empty one a use would
          // never fit either, so it is left out rather than looped on.
          if (report.runs.length === 0) rest = rest.slice(1);
          else finish();
          continue;
        }
        report.runs.push({ run: run.run, ranAt: run.ranAt, uses: rest.slice(0, take) });
        uses += take;
        size = chars;
        rest = rest.slice(take);
      }
    }
  }
  finish();
  return reports;
}
