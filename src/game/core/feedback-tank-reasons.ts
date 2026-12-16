/**
 * Why a tank fights as an enemy or not, for a feedback report's diagnostics (docs/feedback-plan.md,
 * section 5). Pure and read-only: it applies the same rules the run's pool is built with
 * (`communityTanks`, `libraryEnemyVerdict`, `subscriptionEnemyVerdict`) and draws nothing from a
 * random generator. The output holds tank ids and names only: no author, handle or publisher id.
 */
import {
  LIBRARY_SOURCE,
  SUBSCRIBED_SOURCE,
  WEEKLY_PACK_SOURCE,
  type EnemySources,
} from './enemy-sources';
import {
  libraryEnemyVerdict,
  subscriptionEnemyVerdict,
  type ExclusionReason,
} from './library-enemy';
import type { Subscription } from './subscriptions';
import type { TankDesign } from './types';

export type { ExclusionReason } from './library-enemy';

export interface OwnTankReport {
  id: string;
  name: string;
  tier: number;
  avatar: boolean;
  /** `enemy-form`: fights in the enemy form of a tank for both roles. */
  enemy: 'yes' | 'enemy-form' | 'no';
  reason?: ExclusionReason;
  /** In the continued run's pool, but no longer in today's library. */
  removedSince?: true;
}

export interface SubscriptionReport {
  /** The workshop's id of the tank (the subscription's own id, no publisher data). */
  id: string;
  /** Not known for a run tank that is no longer subscribed (`removedSince`). */
  version?: number;
  latestVersion?: number;
  name: string;
  /** None for a code that cannot be read. */
  tier?: number;
  pack: boolean;
  deleted: boolean;
  enemy: 'yes' | 'no';
  reason?: ExclusionReason;
  removedSince?: true;
}

/** The reason a source choice leaves a source out: no community tanks at all, or that source off. */
function sourceReason(choice: EnemySources, source: string): ExclusionReason | undefined {
  if (choice.mix === 'builtin') return 'mix-builtin';
  return choice.sources.includes(source) ? undefined : 'source-off';
}

/** The workshop tanks in a run's pool carry this prefix on the subscription's id. */
const WORKSHOP_PREFIX = 'workshop:';

/**
 * What a continued run was built with (the checkpoint's `enemySources` and `avatarLibrary`): the
 * run restores this pool, not today's library, so the verdicts follow it. Tanks match by id.
 */
export interface RunPool {
  enemySources: EnemySources;
  /** The run's saved enemy pool (`enemySources.localTanks`). */
  localTanks: readonly Pick<TankDesign, 'id' | 'name' | 'classId'>[];
  /** The run's saved player-tank library, to tell a player-only tank from one added since. */
  avatarLibrary?: readonly Pick<TankDesign, 'id'>[];
}

/**
 * Each own tank: does it fight, in which form, and if not, why. In library order. With a run, the
 * verdicts follow the run's pool; a run tank no longer in the library is listed last, `removedSince`.
 */
export function ownTankReports(
  own: readonly TankDesign[],
  enemySources: EnemySources,
  run?: RunPool,
): OwnTankReport[] {
  const sources = run?.enemySources ?? enemySources;
  const sourceOut = sourceReason(sources, LIBRARY_SOURCE);
  const pool = new Map((run?.localTanks ?? []).map((tank) => [tank.id, tank]));
  const players = new Set((run?.avatarLibrary ?? []).map((tank) => tank.id));
  const reports = own.map((tank): OwnTankReport => {
    const report = {
      id: tank.id,
      name: tank.name,
      tier: tank.classId,
      avatar: tank.avatar,
    };
    // The same order `communityTanks` applies: the mix and the source first, then the role.
    if (sourceOut) return { ...report, enemy: 'no', reason: sourceOut };
    if (run) {
      if (pool.has(tank.id)) return { ...report, enemy: tank.avatar ? 'enemy-form' : 'yes' };
      // Left out of the pool and known to the run as a player tank: the role kept it out.
      if (!players.has(tank.id)) return { ...report, enemy: 'no', reason: 'added-since' };
    }
    const verdict = libraryEnemyVerdict(tank);
    return verdict.design
      ? { ...report, enemy: verdict.form }
      : { ...report, enemy: 'no', reason: verdict.reason };
  });
  if (!run) return reports;
  const today = new Set(own.map((tank) => tank.id));
  for (const tank of run.localTanks) {
    if (tank.id.startsWith(WORKSHOP_PREFIX) || today.has(tank.id)) continue;
    reports.push({
      id: tank.id,
      name: tank.name,
      tier: tank.classId,
      avatar: false,
      enemy: 'yes',
      removedSince: true,
    });
  }
  return reports;
}

/**
 * Each subscription: does it fight (at the version held), and if not, why. In list order.
 * `designOf` is the design a subscription draws as (`subscriptionDesign`, a service), for the tier.
 */
export function subscriptionReports(
  subscriptions: readonly Subscription[],
  enemySources: EnemySources,
  designOf: (held: Subscription) => Pick<TankDesign, 'classId'> | null = () => null,
  run?: RunPool,
): SubscriptionReport[] {
  const choice = run?.enemySources ?? enemySources;
  const pool = new Set((run?.localTanks ?? []).map((tank) => tank.id));
  const players = new Set((run?.avatarLibrary ?? []).map((tank) => tank.id));
  const reports = subscriptions.map((held) => {
    const verdict = subscriptionEnemyVerdict(held);
    const report: SubscriptionReport = {
      id: held.id,
      version: held.version,
      latestVersion: held.latestVersion,
      name: held.name,
      pack: held.pack !== undefined,
      deleted: held.handle === null,
      enemy: 'no',
    };
    const tier = designOf(held)?.classId;
    if (tier !== undefined) report.tier = tier;
    // A pack subscription is in the pool through the weekly pack source, any other through the
    // subscribed source (decision 173, `subscribedEnemyDesigns` scopes).
    const sourceOut = sourceReason(
      choice,
      held.pack !== undefined ? WEEKLY_PACK_SOURCE : SUBSCRIBED_SOURCE,
    );
    const key = `${WORKSHOP_PREFIX}${held.id}`;
    if (sourceOut) report.reason = sourceOut;
    else if (run && pool.has(key)) report.enemy = 'yes';
    else if (run && !players.has(key)) report.reason = 'added-since';
    else if (!verdict.enemy) report.reason = verdict.reason;
    else report.enemy = 'yes';
    return report;
  });
  if (!run) return reports;
  const today = new Set(subscriptions.map((held) => `${WORKSHOP_PREFIX}${held.id}`));
  for (const tank of run.localTanks) {
    if (!tank.id.startsWith(WORKSHOP_PREFIX) || today.has(tank.id)) continue;
    reports.push({
      id: tank.id.slice(WORKSHOP_PREFIX.length),
      name: tank.name,
      tier: tank.classId,
      pack: false,
      deleted: false,
      enemy: 'yes',
      removedSince: true,
    });
  }
  return reports;
}

export interface RosterReport {
  key: string;
  /** The tank ids the key holds (or, for a community stand-in, the one it was given). */
  tanks: string[];
  fallback?: 'community-best-fit' | 'builtin';
}

/** What `UnitRoster` exposes read-only: its key table and the stand-ins it served. */
export interface RosterRead {
  units: ReadonlyMap<string, readonly Pick<TankDesign, 'id'>[]>;
  standIns: ReadonlyMap<
    string,
    { kind: 'community-best-fit' | 'builtin'; tanks: readonly string[] }
  >;
}

/** Per roster key: its tank ids and whether the key fell back to a stand-in. Keys sorted. */
export function rosterReports(roster: RosterRead): RosterReport[] {
  const keys = new Set([...roster.units.keys(), ...roster.standIns.keys()]);
  return [...keys].sort().map((key) => {
    const held = roster.units.get(key)?.map((tank) => tank.id) ?? [];
    const standIn = roster.standIns.get(key);
    const report: RosterReport = {
      key,
      tanks: held.length ? held : [...(standIn?.tanks ?? [])],
    };
    if (standIn) report.fallback = standIn.kind;
    return report;
  });
}
