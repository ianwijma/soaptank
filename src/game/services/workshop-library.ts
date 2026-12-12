import { takeLibraryId } from '../core/library-id';
import { ownKey, stampLibrary, subscribedKey } from '../core/library-order';
import { OWN_NAME_MAX, OWN_TANKS_MAX } from '../core/profile-validation';
import {
  markSeen,
  noteLatest,
  pickVersion,
  subscribe,
  subscriptionOf,
  subscriptionOfId,
  subscriptionTankId,
  unsubscribe,
  type Subscription,
} from '../core/subscriptions';
import { installPack, leavePack, type PackInstalled, type PackLeft } from '../core/pack-install';
import { workshopRemixMark } from '../core/remix-mark';
import { decodeBuildCode } from '../core/tank-code-v2';
import type { Profile, TankDesign } from '../core/types';
import { isWorkshopId, type WorkshopPack, type WorkshopTank } from '../core/workshop-api';
import { difficulty } from '../data/catalog';
import { normalizeDesign } from '../simulation/design-stats';
import { cutName } from './account-library';
import { designFromBuild } from './tank-code-build';
import { workshop, type WorkshopClient } from './workshop-client';

/**
 * Workshop tanks in the player's library (decisions 101 to 103): what the game does with a
 * subscription, with no screen in it. The profile holds the list; the network is used only to
 * fetch the tank to subscribe to, and only when the player asks.
 */

/** What shows for a tank whose publisher left. */
export const DELETED_USER = 'deleted user';

/**
 * The design a subscription draws and plays as, or null when its code cannot be read. It is the
 * code's own build (the role marks of the code decide the role, as for any code), under the
 * name and the publisher the workshop gave, with an id that names the tank and its version.
 */
export function subscriptionDesign(subscription: Subscription): TankDesign | null {
  try {
    const design = designFromBuild(decodeBuildCode(subscription.code), subscription.code);
    return {
      ...design,
      id: subscriptionTankId(subscription.id),
      name: subscription.name,
      author: subscription.handle ?? DELETED_USER,
    };
  } catch {
    return null;
  }
}

/**
 * The id of the draft "Open in editor" makes: the workshop tank and the version, so that the
 * editor's address (`?tank=local:<id>`) names one draft, whatever else holds the same build (another
 * tank, another version, a pasted code). It starts with `W`, never with `workshop:`, so nothing
 * mistakes it for the subscribed tank, and it is no library id (`L…`): saving gives the copy its own.
 */
export function subscriptionDraftId(subscription: Pick<Subscription, 'id' | 'version'>): string {
  return `W${subscription.id}.v${subscription.version}`;
}

/**
 * The tank "Open in editor" on a workshop tank's page opens (decision 179): an unsaved copy of the
 * version the page shows, as a tank entered from a code is opened. It carries no subscription and
 * no workshop id (`subscriptionDraftId`), so the address and a reload find the draft the device
 * holds. Name and author are what Copy to library gives (the workshop's name, the publisher's
 * handle), and saving it adds a tank of the player's own.
 */
export function subscriptionDraft(subscription: Subscription): TankDesign | null {
  const design = subscriptionDesign(subscription);
  if (!design) return null;
  return {
    ...design,
    id: subscriptionDraftId(subscription),
    // An own tank's name is kept to 100 characters (`validateDesign`), or it would vanish on reload.
    name: design.name.slice(0, OWN_NAME_MAX),
    difficulty: difficulty(design),
    // Saving it adds a remix of the exact version the page shows (decisions 71, 83).
    remixOf: workshopRemixMark(subscription.id, subscription.version, subscription.name),
  };
}

/**
 * The subscribed tanks as designs, each at the version the player holds (an unreadable one is
 * left out). What runs and the upgrade menu use (G13): a run copies these designs, so a version
 * picked later does not change a run that has begun.
 */
export function subscribedDesigns(subscriptions: readonly Subscription[]): TankDesign[] {
  return subscriptions.flatMap((held) => subscriptionDesign(held) ?? []);
}

/**
 * The subscribed tanks marked usable as an enemy, as enemy designs (decision 160): a tank for the
 * enemy role, and a tank for both roles too. The second is also a player tank in
 * `subscribedDesigns`, so one subscription can be an upgrade choice and an enemy. The player's own
 * library tank marked for both does the same (decision 183, `libraryEnemies`); as a design it is
 * a player tank (`designFromBuild`: "a build usable by the player is a player tank"). Each is at
 * the version held.
 *
 * `scope` (decision 173) splits the two enemy sources: `chosen` is the subscriptions without the
 * pack mark (the "Subscribed tanks" source), `pack` the ones that still carry it (the "Weekly
 * pack" source), `all` both (the default).
 */
export function subscribedEnemyDesigns(
  subscriptions: readonly Subscription[],
  scope: 'all' | 'chosen' | 'pack' = 'all',
): TankDesign[] {
  return subscriptions.flatMap((held) => {
    if (scope === 'chosen' && held.pack !== undefined) return [];
    if (scope === 'pack' && held.pack === undefined) return [];
    try {
      if (!decodeBuildCode(held.code).enemy) return [];
    } catch {
      return [];
    }
    const design = subscriptionDesign(held);
    // The enemy form: its stats are calculated for the enemy role.
    return design ? [normalizeDesign({ ...design, avatar: false })] : [];
  });
}

/** Fetches a tank (at a version, or the latest) as a subscription. Throws a `WorkshopError`. */
export async function fetchSubscription(
  id: string,
  version?: number,
  client: () => WorkshopClient = workshop,
): Promise<Subscription> {
  return subscriptionOf(await client().tank(id, version));
}

export type SubscribeProfile = {
  status: 'subscribed' | 'already' | 'full' | 'unreadable';
  profile: Profile;
};

/**
 * The profile with the tank subscribed to, unless it is subscribed already or the list is full. A
 * new subscription is the library's newest entry (`now` is the time, decision 140).
 */
export function subscribeProfile(
  profile: Profile,
  subscription: Subscription,
  now: number,
): SubscribeProfile {
  const result = subscribe(profile.subscriptions, subscription);
  if (result.status !== 'subscribed') return { status: result.status, profile };
  return {
    status: 'subscribed',
    profile: stampLibrary(
      { ...profile, subscriptions: result.subscriptions },
      subscribedKey(subscription.id),
      now,
    ),
  };
}

/** The profile without the subscription. Its favorite mark stays, as a gone tank's does. */
export function unsubscribeProfile(profile: Profile, id: string): Profile {
  if (!subscriptionOfId(profile.subscriptions, id)) return profile;
  return stampLibrary(
    { ...profile, subscriptions: unsubscribe(profile.subscriptions, id) },
    subscribedKey(id),
    0,
  );
}

/** The profile with the tanks of a pack subscribed to (and the old pack's gone), and what happened. */
export function installPackProfile(
  profile: Profile,
  pack: WorkshopPack,
  keep: ReadonlySet<string>,
  now: number,
): { profile: Profile; done: PackInstalled } {
  const done = installPack(profile.subscriptions, pack, keep);
  return { profile: restamp(profile, done, now), done };
}

/** The profile without the installed pack's tanks, except the ones to keep (decision 114). */
export function leavePackProfile(
  profile: Profile,
  keep: ReadonlySet<string>,
): { profile: Profile; left: PackLeft } {
  const left = leavePack(profile.subscriptions, keep);
  return { profile: restamp(profile, left, 0), left };
}

/**
 * The library's order after a pack came or went: each new tank is the newest entry (`now`, decision
 * 140), each that left loses its stamp. `profile.subscriptions` is replaced by the change's list.
 */
function restamp(profile: Profile, change: PackLeft & { added?: string[] }, now: number): Profile {
  let next: Profile = { ...profile, subscriptions: change.subscriptions };
  for (const id of change.removed) next = stampLibrary(next, subscribedKey(id), 0);
  for (const id of change.added ?? []) next = stampLibrary(next, subscribedKey(id), now);
  return next;
}

/**
 * The subscription at the version the player picked (the version picker; decision 103). It was
 * changed, so it moves to the front of the library order. Nothing else is ever moved to a version.
 */
export function pickVersionProfile(profile: Profile, tank: WorkshopTank, now: number): Profile {
  const held = subscriptionOfId(profile.subscriptions, tank.id);
  const picked = held && pickVersion(held, tank);
  if (!picked) return profile;
  return stampLibrary(replaceSubscription(profile, picked), subscribedKey(tank.id), now);
}

/** A look at the workshop found the newest version of a subscribed tank: noted, nothing else moves. */
export function noteLatestProfile(
  profile: Profile,
  id: string,
  latestVersion: number,
  uses?: number,
): Profile {
  const held = subscriptionOfId(profile.subscriptions, id);
  return held ? replaceSubscription(profile, noteLatest(held, latestVersion, uses)) : profile;
}

/**
 * The start-up look at the workshop gave the newest version of the subscribed tanks (`exists`):
 * each newer one is noted, and nothing else moves, so the library shows "Upgrade" without the
 * player having opened the version picker (decisions 102, 103: only opening the picker marks it
 * seen). A version no newer than the one known, and a tank that is not subscribed, change nothing
 * (the same profile comes back, so nothing is written).
 */
export function noteLatestVersions(profile: Profile, latest: ReadonlyMap<string, number>): Profile {
  let next = profile;
  for (const [id, version] of latest) {
    const held = subscriptionOfId(next.subscriptions, id);
    if (held && version > held.latestVersion) next = noteLatestProfile(next, id, version);
  }
  return next;
}

/**
 * The start-up look at the workshop also gave each subscribed tank's publisher id (`exists`): a
 * subscription made before the game kept it has none, so the library card's author name could not
 * link to the publisher's page. It is filled in where it is missing, with no action from the player
 * and no call of its own; one that is held already is never changed, and a tank that is not
 * subscribed, or whose id is not an id, changes nothing (the same profile comes back, so nothing is
 * written).
 */
export function notePublishers(profile: Profile, publishers: ReadonlyMap<string, string>): Profile {
  let next = profile;
  for (const [id, publisherId] of publishers) {
    const held = subscriptionOfId(next.subscriptions, id);
    if (!held || held.publisherId !== undefined || !isWorkshopId(publisherId)) continue;
    next = replaceSubscription(next, { ...held, publisherId });
  }
  return next;
}

/**
 * The player opened the version picker of a tank: the versions its list showed count as seen, up to
 * `upTo` (the newest version in that list; none given: every version known). A version the list did
 * not show stays unseen. Nothing to mark: the same profile comes back. A pack tank is marked too,
 * though it never offers "Upgrade" (`hasUnseenVersion`): once it is picked or kept as a normal
 * subscription, what the player saw in the picker still counts.
 */
export function markSeenProfile(profile: Profile, id: string, upTo?: number): Profile {
  const held = subscriptionOfId(profile.subscriptions, id);
  if (!held) return profile;
  const next = markSeen(held, upTo);
  return next.seenVersion === held.seenVersion ? profile : replaceSubscription(profile, next);
}

function replaceSubscription(profile: Profile, next: Subscription): Profile {
  return {
    ...profile,
    subscriptions: profile.subscriptions.map((held) => (held.id === next.id ? next : held)),
  };
}

export type CopyResult =
  /** An own, editable tank now in the library; the subscription stays. */
  | { status: 'copied'; profile: Profile; tank: TankDesign }
  /** The library holds as many own tanks as a profile keeps. */
  | { status: 'full'; profile: Profile }
  /** The subscription's code cannot be read. */
  | { status: 'unreadable'; profile: Profile };

/**
 * "Copy to library" (decision 102): an editable copy of the subscribed tank at the version held,
 * as the player's own tank with a new library id. The code stays on it, so a copy that is not
 * changed keeps its role marks. Each press makes one more copy.
 */
export function copySubscription(
  profile: Profile,
  subscription: Subscription,
  now: number,
): CopyResult {
  const design = subscriptionDesign(subscription);
  if (!design) return { status: 'unreadable', profile };
  if (profile.tanks.length >= OWN_TANKS_MAX) return { status: 'full', profile };
  const taken = takeLibraryId(profile);
  const tank: TankDesign = {
    ...design,
    // An own tank's name is kept to 100 characters (`validateDesign`), or it would vanish on reload.
    // Without spaces at its start and end, as every tank joining the library (decision 224): the
    // account library's name rule (`cutName`: trimmed, cut, trimmed again).
    name: cutName(design.name),
    id: taken.id,
    difficulty: difficulty(design),
    // The direct parent: the exact version copied, named as it is now (decisions 71, 79, 83).
    remixOf: workshopRemixMark(subscription.id, subscription.version, subscription.name),
  };
  return {
    status: 'copied',
    tank,
    profile: stampLibrary(
      { ...profile, tanks: [...profile.tanks, tank], nextTankId: taken.nextTankId },
      ownKey(tank.id),
      now,
    ),
  };
}
