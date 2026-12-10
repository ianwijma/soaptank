import { addressText, arenaKey, workshopReferenceOfKey, workshopTankKey } from './app-frame';
import {
  codeIdentity,
  editedLink,
  ownPublished,
  ownShare,
  partsIdentity,
  type PublishedLink,
} from './published';
import type { Subscription } from './subscriptions';
import type { TankDesign } from './types';

/**
 * What the arena's Share button gives (plan, section 4, "Share button": "from the arena the link
 * opens the arena with the same tank"). The tank driven is a published tank in three ways, and each
 * gives the arena's own address naming it (`/arena?tank=<id>[&version=<n>]`, decision 3):
 *
 * - it was opened from the workshop (`key`, the address's workshop tank): that tank, at the version
 *   held when it is a subscription. The one case that is not the workshop's tank as it is: a tank of
 *   the player's own, opened by its id with no version, which is the library copy and may have
 *   been changed since it was published (`ownShare`);
 * - it is a subscribed tank (`workshop:<id>` is its design id) still as the subscription holds it:
 *   the version the player holds;
 * - it is a tank of the player's own, still as it was when published (`ownShare`): the published
 *   tank, whichever version is the newest.
 *
 * Any other tank has no link, so its code is shared; `reason` says why. Pure.
 *
 * The link reopens the opponent too: `enemy` (the key of the workshop tank standing in the field,
 * `enemy=<id>` in the address, decision 3) is part of every link. When no tank was chosen to drive
 * (`chosen` off: the last-used tank is), the opponent alone is the link.
 */
export type ArenaShare = { path: string } | { reason: 'unpublished' | 'changed' };

export function arenaShare(
  held: {
    published: readonly PublishedLink[];
    subscriptions: readonly Subscription[];
    tanks: readonly TankDesign[];
  },
  driven: Pick<TankDesign, 'id' | 'parts'> & Partial<Pick<TankDesign, 'avatar' | 'sourceCode'>>,
  key: string | null,
  enemy: string | null = null,
  chosen = true,
): ArenaShare {
  if (enemy !== null && !chosen) return { path: addressText('/arena', arenaKey(null, enemy)) };
  const path = (id: string, version?: number) => ({
    path: addressText('/arena', arenaKey(workshopTankKey({ id, version }), enemy)),
  });
  const reference = workshopReferenceOfKey(key);
  if (reference) {
    // An own tank opened by its id alone is the library copy, which may have changed since.
    const own = reference.version === undefined ? ownPublished(held, reference.id) : null;
    if (own) return fromOwn(own.link, driven, enemy);
    // Any other is the workshop's tank as it is; a subscription is named at the version held, so
    // one tank has one link whichever way it was opened.
    const subscription = held.subscriptions.find((sub) => sub.id === reference.id);
    return path(reference.id, reference.version ?? subscription?.version);
  }
  const subscription = held.subscriptions.find((sub) => `workshop:${sub.id}` === driven.id);
  // Only the tank as the subscription holds it: an edited copy, or the version before the one held
  // (the last-used tank), is not that tank.
  if (subscription && codeIdentity(subscription.code) === partsIdentity(driven))
    return path(subscription.id, subscription.version);
  // By the id the arena's tank carries (an editor's test of unsaved work carries its library tank's).
  // A link is given only for the build that was published, so a tank from an old-format code that
  // carries an own tank's id never gets that tank's link: it only reads "changed" (a code is
  // shared either way).
  return fromOwn(editedLink(held, { ownTank: driven.id }), driven, enemy);
}

function fromOwn(
  link: PublishedLink | undefined,
  driven: Pick<TankDesign, 'parts'> & Partial<Pick<TankDesign, 'avatar' | 'sourceCode'>>,
  enemy: string | null,
): ArenaShare {
  const give = ownShare(link, driven);
  return give.kind === 'link'
    ? { path: addressText('/arena', arenaKey(workshopTankKey({ id: give.id }), enemy)) }
    : { reason: give.reason };
}
