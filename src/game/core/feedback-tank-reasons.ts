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
}

export interface SubscriptionReport {
  /** The workshop's id of the tank (the subscription's own id, no publisher data). */
  id: string;
  version: number;
  latestVersion: number;
  name: string;
  /** None for a code that cannot be read. */
  tier?: number;
  pack: boolean;
  deleted: boolean;
  enemy: 'yes' | 'no';
  reason?: ExclusionReason;
}

/** The reason a source choice leaves a source out: no community tanks at all, or that source off. */
function sourceReason(choice: EnemySources, source: string): ExclusionReason | undefined {
  if (choice.mix === 'builtin') return 'mix-builtin';
  return choice.sources.includes(source) ? undefined : 'source-off';
}

/** Each own tank: does it fight, in which form, and if not, why. In library order. */
export function ownTankReports(
  own: readonly TankDesign[],
  enemySources: EnemySources,
): OwnTankReport[] {
  const sourceOut = sourceReason(enemySources, LIBRARY_SOURCE);
  return own.map((tank) => {
    const report = {
      id: tank.id,
      name: tank.name,
      tier: tank.classId,
      avatar: tank.avatar,
    };
    // The same order `communityTanks` applies: the mix and the source first, then the role.
    if (sourceOut) return { ...report, enemy: 'no', reason: sourceOut };
    const verdict = libraryEnemyVerdict(tank);
    return verdict.design
      ? { ...report, enemy: verdict.form }
      : { ...report, enemy: 'no', reason: verdict.reason };
  });
}

/**
 * Each subscription: does it fight (at the version held), and if not, why. In list order.
 * `designOf` is the design a subscription draws as (`subscriptionDesign`, a service), for the tier.
 */
export function subscriptionReports(
  subscriptions: readonly Subscription[],
  enemySources: EnemySources,
  designOf: (held: Subscription) => Pick<TankDesign, 'classId'> | null = () => null,
): SubscriptionReport[] {
  return subscriptions.map((held) => {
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
      enemySources,
      held.pack !== undefined ? WEEKLY_PACK_SOURCE : SUBSCRIBED_SOURCE,
    );
    if (sourceOut) report.reason = sourceOut;
    else if (!verdict.enemy) report.reason = verdict.reason;
    else report.enemy = 'yes';
    return report;
  });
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
