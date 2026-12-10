import { withKeptMark } from '../core/kept-tank';
import { subscribedKey } from '../core/library-order';
import { subscriptionOfId, subscriptionTankId, type Subscription } from '../core/subscriptions';
import type { Profile, TankDesign } from '../core/types';
import { EXISTS_MAX_IDS, isWorkshopId } from '../core/workshop-api';
import { savedTankName } from '../simulation/editor-save';
import { cutName } from './account-library';
import { queueKeptNote } from './kept-notes';
import { copySubscription, subscriptionDesign, unsubscribeProfile } from './workshop-library';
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
  return (await checkSubscriptions(subscriptions, client)).gone;
}

/** What the start-up look at the subscribed tanks found. */
export interface SubscriptionCheck {
  /** The subscriptions the workshop says are gone (confirmed by the tank's own page). */
  gone: Subscription[];
  /**
   * The ids the workshop said are still there. A tank in neither list got no clear answer (the
   * request failed, or the page of a tank the list left out failed with anything but "no such
   * tank"): nothing is known about it, and the caller must not act as if it were there or gone.
   */
  exist: Set<string>;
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
  const there = new Set<string>();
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
      for (const held of chunk) if (exist.has(held.id)) there.add(held.id);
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
        // The list left it out but its own page answers: it is there (a stale list).
        there.add(held.id);
      } catch (error) {
        if (error instanceof WorkshopError && error.kind === 'not-found') gone.push(held);
      }
    }
  }
  return { gone, exist: there, latest, publishers };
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
 * them) are not touched, and a tank the player already holds as their own, same name and build,
 * is the one that stays (no second is made), so a tank is never made twice.
 */
export function keepRemovedProfile(
  profile: Profile,
  removed: readonly Pick<Subscription, 'id'>[],
): KeptRemoved {
  let next = profile;
  const kept: TankDesign[] = [];
  const dropped: string[] = [];
  const full: string[] = [];
  /** The favorite mark of the subscription goes to the tank that stands for it. */
  const moveFavorite = (from: Profile, held: Subscription, tankId: string): Profile => {
    const was = subscriptionTankId(held.id);
    if (!from.favoriteTanks.includes(was)) return from;
    const rest = from.favoriteTanks.filter((id) => id !== was);
    return {
      ...from,
      favoriteTanks: rest.includes(tankId)
        ? rest
        : from.favoriteTanks.map((id) => (id === was ? tankId : id)),
    };
  };
  for (const gone of removed) {
    // The subscription as it is now (the player may have picked another version since the check).
    const held = subscriptionOfId(next.subscriptions, gone.id);
    if (!held) continue;
    const design = subscriptionDesign(held);
    if (!design) {
      next = unsubscribeProfile(next, held.id);
      dropped.push(held.id);
      continue;
    }
    // The player already holds this very tank as their own (an earlier copy, or the tank another
    // device made and the sync brought down before this device found the removal): it is the one
    // that stays, and no second is made, or the account would be sent the same tank twice.
    const twin = next.tanks.find((tank) => sameTank(tank, design));
    if (twin) {
      next = moveFavorite(unsubscribeProfile(next, held.id), held, twin.id);
      continue;
    }
    const key = subscribedKey(held.id);
    const copy = copySubscription(next, held, next.libraryChanged[key] ?? 0);
    if (copy.status !== 'copied') {
      // The library holds as many own tanks as a profile keeps: nothing is lost, and the next
      // start looks again. (A code that cannot be read was caught above.)
      full.push(held.id);
      continue;
    }
    // The mark (decisions 208, 210): the maker stays the author, as plain text, and the build it
    // was kept with is what Publish waits to see changed. Its author is the maker (`copySubscription`
    // gave it the publisher's name as the card showed it), not the player.
    const tank = withKeptMark(copy.tank);
    const marked: Profile = {
      ...copy.profile,
      tanks: copy.profile.tanks.map((own) => (own.id === tank.id ? tank : own)),
    };
    next = moveFavorite(unsubscribeProfile(marked, held.id), held, tank.id);
    kept.push(tank);
  }
  return { profile: next, kept, dropped, full };
}

/**
 * The one way a held subscription becomes a kept own tank, whichever path finds the tank gone (the
 * start-up check in the game, or the subscription sync when the row left the account): it applies
 * `keepRemovedProfile` through the host and queues the one-time note for the tanks it made
 * (decision 209, `kept-notes.ts`). `after` changes the same profile in the same step. Only tanks
 * made just now are told: a tank another device made and the sync brought down, and a tank the
 * player already held, make none. Returns the names of the tanks made.
 */
export function keepAndTell(
  host: { apply(change: (profile: Profile) => Profile): void },
  removed: readonly Pick<Subscription, 'id'>[],
  after: (profile: Profile) => Profile = (profile) => profile,
): string[] {
  // `apply` may run the change again on the live profile later; the names are those of the first
  // run, which is the one that is synchronous.
  let made: string[] | undefined;
  host.apply((profile) => {
    const kept = keepRemovedProfile(profile, removed);
    made ??= kept.kept.map((tank) => tank.name);
    return after(kept.profile);
  });
  const names = made ?? [];
  queueKeptNote(names);
  return names;
}

/**
 * The same tank: the name an own tank can keep (a copy is named by `cutName`: trimmed, cut,
 * trimmed) and the same build, whichever code wrote it. The own tank's name is trimmed too, so a
 * name stored with spaces around it (before decision 224) still matches.
 */
function sameTank(own: TankDesign, design: TankDesign): boolean {
  return (
    savedTankName(own.name) === cutName(design.name) &&
    own.avatar === design.avatar &&
    JSON.stringify(own.parts) === JSON.stringify(design.parts)
  );
}
