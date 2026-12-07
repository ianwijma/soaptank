import { OWN_TANKS_MAX } from '../core/profile-validation';
import {
  subscribe,
  subscriptionOf,
  subscriptionOfId,
  subscriptionTankId,
  unsubscribe,
  type Subscription,
} from '../core/subscriptions';
import { decodeBuildCode } from '../core/tank-code-v2';
import type { Profile, TankDesign } from '../core/types';
import { difficulty } from '../data/catalog';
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
      id: subscriptionTankId(subscription.id, subscription.version),
      name: subscription.name,
      author: subscription.handle ?? DELETED_USER,
    };
  } catch {
    return null;
  }
}

/** Fetches a tank (at a version, or the latest) as a subscription. Throws a `WorkshopError`. */
export async function fetchSubscription(
  id: string,
  version?: number,
  client: () => WorkshopClient = workshop,
): Promise<Subscription> {
  return subscriptionOf(await client().tank(id, version));
}

export type SubscribeProfile = { status: 'subscribed' | 'already' | 'full'; profile: Profile };

/** The profile with the tank subscribed to, unless it is subscribed already or the list is full. */
export function subscribeProfile(profile: Profile, subscription: Subscription): SubscribeProfile {
  const result = subscribe(profile.subscriptions, subscription);
  return {
    status: result.status,
    profile:
      result.status === 'subscribed'
        ? { ...profile, subscriptions: result.subscriptions }
        : profile,
  };
}

/** The profile without the subscription. Its favorite mark stays, as a gone tank's does. */
export function unsubscribeProfile(profile: Profile, id: string): Profile {
  return subscriptionOfId(profile.subscriptions, id)
    ? { ...profile, subscriptions: unsubscribe(profile.subscriptions, id) }
    : profile;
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
export function copySubscription(profile: Profile, subscription: Subscription): CopyResult {
  const design = subscriptionDesign(subscription);
  if (!design) return { status: 'unreadable', profile };
  if (profile.tanks.length >= OWN_TANKS_MAX) return { status: 'full', profile };
  const tank: TankDesign = {
    ...design,
    id: `L${profile.nextTankId}`,
    difficulty: difficulty(design),
  };
  return {
    status: 'copied',
    tank,
    profile: { ...profile, tanks: [...profile.tanks, tank], nextTankId: profile.nextTankId + 1 },
  };
}
