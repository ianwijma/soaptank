import type { Subscription } from '../core/subscriptions';
import type { Profile } from '../core/types';
import { EXISTS_MAX_IDS, isWorkshopId } from '../core/workshop-api';
import { unsubscribeProfile } from './workshop-library';
import { WorkshopError, workshop, type WorkshopClient } from './workshop-client';

/**
 * Removed tanks leave the device (plan, workstream G, "Limits of removal": "Copies already
 * installed on a device cannot be recalled; the game drops them the next time it is online";
 * client work G19). A removed tank is hidden from everyone, so a subscription to it can never be
 * picked up again: when the game can reach the workshop it asks which of the subscribed tanks are
 * still there, in one request for up to 100, and drops the ones that are not. A tank the player
 * copied to their library is their own and stays. Only the workshop's own word drops a tank: no
 * answer (offline, an error, a server that does not know the call yet) drops nothing, and a tank
 * the list leaves out is dropped only when its own page says "no such tank" too (a list that was
 * cached, or came from a server that lost its data, must not take every tank at once).
 */

/**
 * The subscriptions the workshop says are gone. A request that gets no answer says nothing about
 * its tanks. Never throws.
 */
export async function removedSubscriptions(
  subscriptions: readonly Subscription[],
  client: () => WorkshopClient = workshop,
): Promise<Subscription[]> {
  return (await checkSubscriptions(subscriptions, client)).gone;
}

/** What the start-up look at the subscribed tanks found. */
export interface SubscriptionCheck {
  /** The subscriptions the workshop says are gone (confirmed by the tank's own page). */
  gone: Subscription[];
  /**
   * The newest version the workshop gave for each subscribed tank that is still there (a tank
   * that is not there, or an answer without it, is not in it). Noted, never marked as seen
   * (decision 102: a new version "shows as available").
   */
  latest: Map<string, number>;
  /**
   * The publisher's id of each subscribed tank that is still there and has a publisher page. The
   * game fills it in on a subscription that has none (made before the game kept it), from this
   * same answer and with no request of its own.
   */
  publishers: Map<string, string>;
}

/**
 * The one start-up look at the subscribed tanks (`exists`, one request for up to 100): which are
 * gone, and the newest version of the others, so "Upgrade" can show with no look at the version
 * picker (decisions 102, 103 and 128). With no subscription, no request is made. Never throws.
 */
export async function checkSubscriptions(
  subscriptions: readonly Subscription[],
  client: () => WorkshopClient = workshop,
): Promise<SubscriptionCheck> {
  const gone: Subscription[] = [];
  const latest = new Map<string, number>();
  const publishers = new Map<string, string>();
  // A stored id the workshop could not have given (an odd old record) is not asked about, so it
  // can neither be dropped nor stop the others from being looked at.
  const askable = subscriptions.filter((held) => isWorkshopId(held.id));
  for (let start = 0; start < askable.length; start += EXISTS_MAX_IDS) {
    const chunk = askable.slice(start, start + EXISTS_MAX_IDS);
    let missing: Subscription[];
    try {
      const answer = await client().exists(chunk.map((held) => held.id));
      const exist = new Set(answer.exist);
      missing = chunk.filter((held) => !exist.has(held.id));
      // A tank the list names has its newest version; one it leaves out has none to note.
      for (const [id, version] of answer.latest) if (exist.has(id)) latest.set(id, version);
      for (const [id, owner] of answer.publisher) if (exist.has(id)) publishers.set(id, owner);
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
  return { gone, latest, publishers };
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
