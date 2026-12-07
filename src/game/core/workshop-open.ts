import { ownPublished, type PublishedLink } from './published';
import type { Subscription } from './subscriptions';
import type { Profile, TankDesign } from './types';
import type { WorkshopReference } from './workshop-reference';

/**
 * What the editor and the arena do with an address that names a workshop tank
 * (`?tank=<id>[&version=<n>]`, decision 3; plan G8). Pure: it looks only at the profile and says
 * where the tank comes from, so the shell knows whether it can open it at once or must ask the
 * workshop (and so a device with no network still opens everything it holds).
 *
 * - **own**: the player published this tank (and still has it in the library). With no version
 *   named, the editor opens it as the working copy of the NEXT version (`nextVersion`: the newest
 *   version the player published, plus one).
 * - **subscribed**: the player is subscribed, and holds the version asked for (or no version was
 *   asked: the one held). Opens from the profile, with no network.
 * - **fetch**: the workshop must be asked: the tank is not in the library, or another version of
 *   it than the one held was named.
 */
export type WorkshopOpening =
  | { kind: 'own'; link: PublishedLink; tank: TankDesign; nextVersion: number }
  | { kind: 'subscribed'; subscription: Subscription }
  | { kind: 'fetch'; reference: WorkshopReference };

export function openWorkshopReference(
  profile: Pick<Profile, 'published' | 'tanks' | 'subscriptions'>,
  reference: WorkshopReference,
): WorkshopOpening {
  // A version named on an own tank is a look at that published version, not the working copy
  // (UNCONFIRMED: the plan names only the address without a version).
  if (reference.version === undefined) {
    const own = ownPublished(profile, reference.id);
    if (own) return { kind: 'own', ...own, nextVersion: own.link.version + 1 };
  }
  const held = profile.subscriptions.find((subscription) => subscription.id === reference.id);
  if (held && (reference.version === undefined || reference.version === held.version))
    return { kind: 'subscribed', subscription: held };
  return { kind: 'fetch', reference };
}
