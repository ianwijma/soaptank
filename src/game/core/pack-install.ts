import { publisherIdOf, subscribe, type Subscription } from './subscriptions';
import type { WorkshopPack, WorkshopPackTank } from './workshop-api';

/**
 * Installing a weekly pack (decisions 113, 114): the pack is a group subscription. Each tank of it is
 * subscribed at the version the pack froze, marked with the pack's date (`Subscription.pack`), and
 * after that it is a subscription like any other: fixed at that version, never moved to a newer one
 * by itself, kept in the profile with its code so it plays with no server, and acting as an enemy
 * through the "Subscribed tanks" source (lane C2).
 *
 * A tank the player picks a version of (the version picker) is theirs from then on, without the
 * pack's mark (decision 166: `pickVersion`), so leaving or switching never removes it.
 *
 * One pack is installed at a time. Switching to another shows the old pack's tanks with a "keep"
 * tick each, nothing ticked at first: a ticked tank stays as the player's own subscription (the
 * pack's mark comes off it), the others leave the library.
 *
 * Pure: no storage and no network.
 */

/** A tank of a pack as a subscription: the frozen version, seen and latest, marked with the week. */
export function packSubscription(tank: WorkshopPackTank, week: string): Subscription {
  return {
    id: tank.id,
    version: tank.version,
    code: tank.code,
    name: tank.name,
    handle: tank.publisher.handle,
    ...publisherIdOf(tank.publisher),
    latestVersion: tank.version,
    seenVersion: tank.version,
    uses: 0,
    pack: week,
  };
}

/** The subscriptions that came in with a pack, in library order. */
export function packMembers(subscriptions: readonly Subscription[]): Subscription[] {
  return subscriptions.filter((held) => held.pack !== undefined);
}

/**
 * The date of the pack the player is subscribed to: the newest of the packs their subscriptions
 * came in with (only one is installed at a time, so this is that one), or none.
 */
export function installedWeek(subscriptions: readonly Subscription[]): string | null {
  let week: string | null = null;
  for (const held of subscriptions)
    if (held.pack !== undefined && (week === null || held.pack > week)) week = held.pack;
  return week;
}

/**
 * The newest pack's date when it is newer than the installed pack (decision 114: the new-week
 * notice), else none. A player with no pack installed has nothing to be told. `weeks` is the list
 * of packs, newest first, as the workshop gives it.
 */
export function newerWeek(
  weeks: readonly { week: string }[],
  installed: string | null,
): string | null {
  const newest = weeks[0]?.week;
  return installed !== null && newest !== undefined && newest > installed ? newest : null;
}

/** The pack's tanks in the order of the poster: tier by tier, each by rank. */
export function packTanks(pack: WorkshopPack): WorkshopPackTank[] {
  return pack.tiers.flatMap((tier) => tier.tanks);
}

export interface PackLeft {
  subscriptions: Subscription[];
  /** The ids that left the library. */
  removed: string[];
  /** The ids that stayed, now the player's own subscriptions. */
  kept: string[];
}

/**
 * The list without the installed pack: each of its tanks leaves, except the ones in `keep`, which
 * stay with the pack's mark taken off. A tank the player chose themselves is never touched.
 */
export function leavePack(
  subscriptions: readonly Subscription[],
  keep: ReadonlySet<string>,
): PackLeft {
  const removed: string[] = [];
  const kept: string[] = [];
  const next: Subscription[] = [];
  for (const held of subscriptions) {
    if (held.pack === undefined) next.push(held);
    else if (keep.has(held.id)) {
      const own: Subscription = { ...held };
      delete own.pack;
      next.push(own);
      kept.push(held.id);
    } else removed.push(held.id);
  }
  return { subscriptions: next, removed, kept };
}

export interface PackInstalled extends PackLeft {
  /** The ids newly subscribed to, in the pack's order. */
  added: string[];
  /** Tanks of the pack the player had already (their own subscription, or a kept one): left as they are. */
  already: number;
  /** Tanks that did not fit in the full library. */
  full: number;
  /** Tanks whose code or name this game cannot keep. */
  unreadable: number;
}

/**
 * The list with `pack` installed. When another pack is installed it goes first (`leavePack`, with
 * `keep`); a tank the player already holds stays as it is, at the version they hold, and is not part
 * of the pack. Installing the pack that is installed already adds only what is missing.
 */
export function installPack(
  subscriptions: readonly Subscription[],
  pack: WorkshopPack,
  keep: ReadonlySet<string> = new Set(),
): PackInstalled {
  const installed = installedWeek(subscriptions);
  const left: PackLeft =
    installed !== null && installed !== pack.week
      ? leavePack(subscriptions, keep)
      : { subscriptions: [...subscriptions], removed: [], kept: [] };
  let list = left.subscriptions;
  const added: string[] = [];
  let already = 0;
  let full = 0;
  let unreadable = 0;
  for (const tank of packTanks(pack)) {
    const result = subscribe(list, packSubscription(tank, pack.week));
    if (result.status === 'subscribed') {
      list = result.subscriptions;
      added.push(tank.id);
    } else if (result.status === 'already') already += 1;
    else if (result.status === 'full') full += 1;
    else unreadable += 1;
  }
  return { ...left, subscriptions: list, added, already, full, unreadable };
}

// ---- What the page says ------------------------------------------------------------------------

const tanksOf = (n: number) => `${n} ${n === 1 ? 'tank' : 'tanks'}`;

/** The sentence after installing a pack. */
export function installedText(done: PackInstalled): string {
  const parts: string[] = [];
  if (done.added.length > 0)
    parts.push(
      `Subscribed to ${tanksOf(done.added.length)}. They are in your library as the pack froze them.`,
    );
  else parts.push('Nothing new to add.');
  if (done.already > 0) parts.push(`You already had ${tanksOf(done.already)}.`);
  if (done.full > 0) parts.push(`Your library is full: ${tanksOf(done.full)} did not fit.`);
  if (done.unreadable > 0)
    parts.push(`${tanksOf(done.unreadable)} cannot be read by this version of the game.`);
  // A tank of the old pack that the new one has too is there again: it did not leave.
  const gone = done.removed.filter((id) => !done.added.includes(id)).length;
  if (gone > 0) parts.push(`${tanksOf(gone)} of the old pack left.`);
  return parts.join(' ');
}

/** The sentence after leaving a pack. */
export function leftText(left: PackLeft): string {
  const parts = [`${tanksOf(left.removed.length)} left your library.`];
  if (left.kept.length > 0) parts.push(`${tanksOf(left.kept.length)} stayed.`);
  return parts.join(' ');
}
