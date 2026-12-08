import { addressText, workshopTankKey } from './app-frame';
import { ownShare, editedLink, type PublishedLink } from './published';
import type { Subscription } from './subscriptions';
import type { TankDesign } from './types';

/**
 * What the arena's Share button gives (plan, section 4, "Share button": "from the arena the link
 * opens the arena with the same tank"). The tank driven is a published tank in three ways, and each
 * gives the arena's own address naming it (`/arena?tank=<id>[&version=<n>]`, decision 3):
 *
 * - it was opened from the workshop (`driven` came by its address, `key`): that tank and version;
 * - it is a subscribed tank (`workshop:<id>` is its design id): the version the player holds;
 * - it is a tank of the player's own, still as it was when published (`ownShare`): the published
 *   tank, whichever version is the newest.
 *
 * Any other tank has no link, so its code is shared; `reason` says why. Pure.
 */
export type ArenaShare = { path: string } | { reason: 'unpublished' | 'changed' };

export function arenaShare(
  held: {
    published: readonly PublishedLink[];
    subscriptions: readonly Subscription[];
  },
  driven: Pick<TankDesign, 'id' | 'parts'>,
  key: string | null,
): ArenaShare {
  if (key !== null) return { path: addressText('/arena', key) };
  const subscribed = held.subscriptions.find(
    (subscription) => `workshop:${subscription.id}` === driven.id,
  );
  if (subscribed)
    return {
      path: addressText(
        '/arena',
        workshopTankKey({ id: subscribed.id, version: subscribed.version }),
      ),
    };
  const give = ownShare(editedLink(held, { initialId: driven.id }), driven);
  return give.kind === 'link'
    ? { path: addressText('/arena', workshopTankKey({ id: give.id })) }
    : { reason: give.reason };
}
