import { isWorkshopId, type WorkshopTank } from './workshop-api';
import { MAX_CODE_LENGTH, isBuildCode } from './tank-code-v2';

/**
 * A subscription (decisions 101, 102, 113 of the workshop round): a read-only workshop tank in the
 * player's library, at ONE fixed version. It never moves to a newer version by itself: a new version
 * is only noted (`latestVersion`), and the player compares it with the one they have and picks
 * (the version picker). The code is kept, so the tank plays and draws with no server.
 *
 * Pure: no storage and no network. The profile keeps the list (`Profile.subscriptions`, one list
 * per profile slot, like the favorites).
 */
export interface Subscription {
  /** The workshop's id of the tank. */
  id: string;
  /** The version the player has: the one the library draws and the game plays. */
  version: number;
  /** The full code of that version. */
  code: string;
  /** The tank's name; a published name is permanent (decision 109), so it is the same in every version. */
  name: string;
  /** The publisher's handle as of the last look; `null` is a deleted user. */
  handle: string | null;
  /**
   * The id of the publisher's page (decisions 119, 122): the library card's author name links to
   * it. None for a subscription made before the id was kept (it comes only with a version picked
   * in the version picker, or with subscribing again: a look that only notes the newest version
   * does not carry it) and for a deleted user, who has no page.
   */
  publisherId?: string;
  /** The newest version the game has heard of. Never lower than `version`. */
  latestVersion: number;
  /**
   * The newest version the player has seen: at subscribing, and whenever they open the version
   * picker (decision 128). A newer `latestVersion` than this makes the picker's button read
   * "Upgrade" (decision 103).
   */
  seenVersion: number;
  /** Uses since publication, as of the last look. */
  uses: number;
  /**
   * The date of the weekly pack this subscription came in with (decision 113: installing a pack
   * subscribes the player to its tanks as a group), or none for a tank the player chose. The use
   * counter tells the two apart (`use-reports.ts`).
   */
  pack?: string;
}

const PACK_WEEK = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The most subscriptions a profile keeps (UNCONFIRMED: no decision names a limit; a profile keeps
 * 200 own tanks, so this is the same). Each holds a code of up to `MAX_CODE_LENGTH` characters.
 */
export const SUBSCRIPTIONS_MAX = 200;
const MAX_VERSION = 999_999_999;
/** Name and handle lengths the game tolerates in a stored subscription (the server keeps them shorter). */
const MAX_TEXT = 1000;

/**
 * The design id of a subscribed tank: it names the tank, never a local tank. It holds no version
 * (UNCONFIRMED), so a favorite mark stays when the player picks another version.
 */
export function subscriptionTankId(id: string): string {
  return `workshop:${id}`;
}

/** A subscription made from a tank page's answer: the version it shows, with the latest as seen. */
export function subscriptionOf(tank: WorkshopTank): Subscription {
  return {
    id: tank.id,
    version: tank.version.version,
    code: tank.version.code,
    name: tank.name,
    handle: tank.publisher.handle,
    ...publisherIdOf(tank.publisher),
    latestVersion: Math.max(tank.latestVersion, tank.version.version),
    // Opening the tank page showed every version, so the newest is seen.
    seenVersion: Math.max(tank.latestVersion, tank.version.version),
    uses: tank.uses.total,
  };
}

/** The publisher's id as a subscription keeps it: a page's id, or nothing for a deleted user. */
export function publisherIdOf(publisher: { id: string | null }): { publisherId?: string } {
  return publisher.id !== null && isWorkshopId(publisher.id) ? { publisherId: publisher.id } : {};
}

/**
 * Whether a newer version is out that the player has not seen (decision 103: the button reads
 * "Upgrade"). Never for a tank held through the weekly pack (decision 206): a pack stays frozen,
 * so its tanks do not offer an upgrade. The tank's page and the picker stay open to the player,
 * and a version picked there makes it a normal subscription (the pack mark comes off, decisions
 * 114 and 166), which follows this rule from then on; so does a tank kept with the "keep" tick.
 */
export function hasUnseenVersion(subscription: Subscription): boolean {
  return subscription.pack === undefined && subscription.latestVersion > subscription.seenVersion;
}

/**
 * The subscription at another version: the player picked it in the version picker (back to an older
 * one, or on to a newer one; decision 103). The answer is the tank at that version. Picking
 * means the picker was open, so the versions its page listed count as seen (decision 128), up to
 * the page's newest and no further. Null when that version is not one a stored profile would keep
 * (see `subscribe`): the subscription stays as it is.
 *
 * A tank that came in with a weekly pack is the player's own choice from here (decision 166): its
 * pack mark comes off, so leaving or switching the pack no longer removes it.
 */
export function pickVersion(subscription: Subscription, tank: WorkshopTank): Subscription | null {
  const latest = Math.max(tank.latestVersion, tank.version.version, subscription.latestVersion);
  const picked: Subscription = {
    ...subscription,
    version: tank.version.version,
    code: tank.version.code,
    name: tank.name,
    handle: tank.publisher.handle,
    latestVersion: latest,
    // The picker's list held up to this page's newest version: a newer one the game heard of
    // elsewhere (the start-up check) and the list did not show stays unseen.
    seenVersion: Math.max(subscription.seenVersion, tank.latestVersion, tank.version.version),
    uses: tank.uses.total,
  };
  // The look at the workshop names the publisher: an older subscription gets its id now, and a
  // deleted user's goes.
  delete picked.publisherId;
  Object.assign(picked, publisherIdOf(tank.publisher));
  delete picked.pack;
  return validSubscription(picked);
}

/**
 * The newest version the game has heard of, from a look at the workshop. It never lowers the
 * number, never moves the version held and never marks anything as seen: a newer version only
 * shows as available (decision 102).
 */
export function noteLatest(
  subscription: Subscription,
  latestVersion: number,
  uses?: number,
): Subscription {
  return {
    ...subscription,
    latestVersion: Math.max(subscription.latestVersion, latestVersion),
    uses: uses ?? subscription.uses,
  };
}

/**
 * The player opened the version picker (decision 128): the versions it listed count as seen, that
 * is `upTo` (the newest version the picker's list held) or, with none given, every version known.
 * A version the game has heard of that the list did not show stays unseen. Never lowers it.
 */
export function markSeen(subscription: Subscription, upTo?: number): Subscription {
  const seen = Math.min(upTo ?? subscription.latestVersion, subscription.latestVersion);
  return { ...subscription, seenVersion: Math.max(subscription.seenVersion, seen) };
}

export function subscriptionOfId(
  subscriptions: readonly Subscription[],
  id: string,
): Subscription | undefined {
  return subscriptions.find((held) => held.id === id);
}

export type SubscribeResult =
  | { status: 'subscribed'; subscriptions: Subscription[] }
  /** The tank is subscribed already: nothing changes (a version is picked in the picker). */
  | { status: 'already'; subscriptions: Subscription[] }
  | { status: 'full'; subscriptions: Subscription[] }
  /** The answer holds something a stored subscription may not (a code or name of another shape). */
  | { status: 'unreadable'; subscriptions: Subscription[] };

/**
 * The list with one more subscription at the end, unless the tank is in it already, the list is
 * full, or the subscription is not one a stored profile would keep: it must still be there after
 * a reload.
 */
export function subscribe(
  subscriptions: readonly Subscription[],
  next: Subscription,
): SubscribeResult {
  if (subscriptionOfId(subscriptions, next.id))
    return { status: 'already', subscriptions: [...subscriptions] };
  const storable = validSubscription(next);
  if (!storable) return { status: 'unreadable', subscriptions: [...subscriptions] };
  if (subscriptions.length >= SUBSCRIPTIONS_MAX)
    return { status: 'full', subscriptions: [...subscriptions] };
  return { status: 'subscribed', subscriptions: [...subscriptions, storable] };
}

/** The list without the tank. */
export function unsubscribe(subscriptions: readonly Subscription[], id: string): Subscription[] {
  return subscriptions.filter((held) => held.id !== id);
}

// ---- Reading a stored list ---------------------------------------------------------------------

const whole = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function validSubscription(value: unknown): Subscription | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const s = value as Record<string, unknown>;
  if (!isWorkshopId(s.id) || !whole(s.version, 1, MAX_VERSION)) return null;
  if (typeof s.code !== 'string' || s.code.length > MAX_CODE_LENGTH || !isBuildCode(s.code))
    return null;
  if (typeof s.name !== 'string' || s.name.length > MAX_TEXT) return null;
  if (s.handle !== null && (typeof s.handle !== 'string' || s.handle.length > MAX_TEXT))
    return null;
  const latest = whole(s.latestVersion, 1, MAX_VERSION)
    ? Math.max(s.latestVersion, s.version)
    : s.version;
  // The seen version lies from the version held up to the newest one known.
  const seen = whole(s.seenVersion, 1, MAX_VERSION)
    ? Math.min(Math.max(s.seenVersion, s.version), latest)
    : latest;
  return {
    id: s.id,
    version: s.version,
    code: s.code,
    name: s.name,
    handle: s.handle,
    ...(isWorkshopId(s.publisherId) ? { publisherId: s.publisherId } : {}),
    latestVersion: latest,
    seenVersion: seen,
    uses: whole(s.uses, 0, Number.MAX_SAFE_INTEGER) ? s.uses : 0,
    ...(typeof s.pack === 'string' && PACK_WEEK.test(s.pack) ? { pack: s.pack } : {}),
  };
}

/**
 * A stored list of subscriptions: each entry that is not one is left out, a tank once (the first),
 * at most `SUBSCRIPTIONS_MAX`. The code's text is checked for its shape only; a code that does not
 * decode is left out when the library draws it, and the player can still unsubscribe.
 */
export function validSubscriptions(value: unknown): Subscription[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const kept: Subscription[] = [];
  for (const entry of value) {
    const subscription = validSubscription(entry);
    if (!subscription || seen.has(subscription.id)) continue;
    seen.add(subscription.id);
    kept.push(subscription);
    if (kept.length >= SUBSCRIPTIONS_MAX) break;
  }
  return kept;
}
