import { subscribedKey } from '../core/library-order';
import { subscriptionOfId, subscriptionTankId, type Subscription } from '../core/subscriptions';
import type { Profile, TankDesign } from '../core/types';
import { EXISTS_MAX_IDS, isWorkshopId } from '../core/workshop-api';
import { copySubscription, unsubscribeProfile } from './workshop-library';
import { WorkshopError, workshop, type WorkshopClient } from './workshop-client';

/**
 * Removed tanks stay with the player as their own (plan, workstream G, "Limits of removal";
 * decision 199 of 2026-12-09, which replaces "the game drops them the next time it is online";
 * client work G19). A removed tank is hidden from everyone, so a subscription to it can never be
 * picked up again: when the game can reach the workshop it asks which of the subscribed tanks are
 * still there, in one request for up to 100, and turns the ones that are not into the player's own
 * tanks (`keepRemovedProfile`). A tank its publisher only hid still exists (decision 110:
 * subscribers keep it), so it stays a subscription. Only the workshop's own word converts a tank:
 * no answer (offline, an error, a server that does not know the call yet) changes nothing, and a
 * tank the list leaves out is converted only when its own page says "no such tank" too (a list
 * that was cached, or came from a server that lost its data, must not take every tank at once).
 */

/**
 * The subscriptions the workshop says are gone. A request that gets no answer says nothing about
 * its tanks. Never throws.
 */
export async function removedSubscriptions(
  subscriptions: readonly Subscription[],
  client: () => WorkshopClient = workshop,
): Promise<Subscription[]> {
  const gone: Subscription[] = [];
  // A stored id the workshop could not have given (an odd old record) is not asked about, so it
  // can neither be dropped nor stop the others from being looked at.
  const askable = subscriptions.filter((held) => isWorkshopId(held.id));
  for (let start = 0; start < askable.length; start += EXISTS_MAX_IDS) {
    const chunk = askable.slice(start, start + EXISTS_MAX_IDS);
    let missing: Subscription[];
    try {
      const exist = new Set(await client().exists(chunk.map((held) => held.id)));
      missing = chunk.filter((held) => !exist.has(held.id));
    } catch {
      // This part could not be answered; it is looked at again the next time the game starts.
      continue;
    }
    // A tank is dropped for good, so the list's word is checked against the tank's own address:
    // a list that was cached, or came from a server that lost its data, must not take every tank
    // at once on its own. Only "no such tank" confirms; anything else keeps the tank.
    for (const held of missing) {
      try {
        await client().tank(held.id);
      } catch (error) {
        if (error instanceof WorkshopError && error.kind === 'not-found') gone.push(held);
      }
    }
  }
  return gone;
}

export interface KeptRemoved {
  profile: Profile;
  /** The own tanks the removed subscriptions became, in the order they were given. */
  kept: TankDesign[];
  /** Ids of subscriptions whose code cannot be read: there is no tank to keep, so they are dropped. */
  dropped: string[];
  /** Ids of subscriptions that stay subscriptions because the library holds as many own tanks as it can. */
  full: string[];
}

/**
 * What a removed tank becomes (decision 199, the maintainer's word of 2026-12-09): "they keep it in
 * their library, it will just stay there as their own tank". Each removed subscription the profile
 * still holds is replaced by an ordinary own tank (`copySubscription`: the build of the version
 * held under the name it showed, the role marks of its code, a new library id) and the
 * subscription, with its pack mark, is gone. The tank keeps its place in the library order and its
 * favorite mark. It follows the account through the library sync like any own tank: the
 * subscription's row leaves the account's subscriptions (the subscription sync) and the tank joins
 * its library; a second device that did the same, or that pulls it, ends with one (the sync links
 * the same name and code instead of copying, `planSync`).
 *
 * A subscription whose code cannot be read has nothing to keep and is dropped, as before. One that
 * cannot become a tank because the library holds as many own tanks as a profile keeps stays a
 * subscription (nothing is lost) and is looked at again the next time the game starts.
 * Subscriptions the profile no longer holds (the player unsubscribed meanwhile, or the sync took
 * them) are not touched, so a tank is never made twice.
 */
export function keepRemovedProfile(
  profile: Profile,
  removed: readonly Pick<Subscription, 'id'>[],
): KeptRemoved {
  let next = profile;
  const kept: TankDesign[] = [];
  const dropped: string[] = [];
  const full: string[] = [];
  for (const gone of removed) {
    // The subscription as it is now (the player may have picked another version since the check).
    const held = subscriptionOfId(next.subscriptions, gone.id);
    if (!held) continue;
    const key = subscribedKey(held.id);
    const copy = copySubscription(next, held, next.libraryChanged[key] ?? 0);
    if (copy.status === 'full') {
      full.push(held.id);
      continue;
    }
    if (copy.status === 'unreadable') {
      next = unsubscribeProfile(next, held.id);
      dropped.push(held.id);
      continue;
    }
    const was = subscriptionTankId(held.id);
    next = unsubscribeProfile(copy.profile, held.id);
    if (next.favoriteTanks.includes(was))
      next = {
        ...next,
        favoriteTanks: next.favoriteTanks.map((id) => (id === was ? copy.tank.id : id)),
      };
    kept.push(copy.tank);
  }
  return { profile: next, kept, dropped, full };
}
