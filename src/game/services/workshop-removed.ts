import type { Subscription } from '../core/subscriptions';
import type { Profile } from '../core/types';
import { EXISTS_MAX_IDS } from '../core/workshop-api';
import { unsubscribeProfile } from './workshop-library';
import { workshop, type WorkshopClient } from './workshop-client';

/**
 * Removed tanks leave the device (plan, workstream G, "Limits of removal": "Copies already
 * installed on a device cannot be recalled; the game drops them the next time it is online";
 * client work G19). A removed tank is hidden from everyone, so a subscription to it can never be
 * picked up again: when the game can reach the workshop it asks which of the subscribed tanks are
 * still there, in one request for up to 100, and drops the ones that are not. A tank the player
 * copied to their library is their own and stays. Only the workshop's own answer drops a tank: no
 * answer (offline, an error, a server that does not know the call yet) drops nothing.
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
  for (let start = 0; start < subscriptions.length; start += EXISTS_MAX_IDS) {
    const chunk = subscriptions.slice(start, start + EXISTS_MAX_IDS);
    try {
      const exist = new Set(await client().exists(chunk.map((held) => held.id)));
      gone.push(...chunk.filter((held) => !exist.has(held.id)));
    } catch {
      // This part could not be answered; it is looked at again the next time the game starts.
    }
  }
  return gone;
}

/** The profile without these subscriptions (each leaves the library order like an unsubscribe). */
export function dropRemovedProfile(profile: Profile, removed: readonly Subscription[]): Profile {
  return removed.reduce((next, held) => unsubscribeProfile(next, held.id), profile);
}

/**
 * What the player is told when tanks left (UNCONFIRMED wording: the plan does not say whether the
 * player is told; a tank that vanishes without a word would look like a bug).
 */
export function removedNotice(removed: readonly Subscription[]): string {
  if (removed.length === 0) return '';
  const names = removed.map((held) => held.name);
  if (removed.length === 1)
    return `The tank ${names[0]} was removed from the workshop, so it left your tanks.`;
  const shown = names.slice(0, 3).join(', ');
  const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
  return `${removed.length} tanks were removed from the workshop, so they left your tanks: ${shown}${more}.`;
}
