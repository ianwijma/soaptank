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
 * - **own-version**: the player published this tank and names one of its versions (plan, section 4:
 *   "With a version number, the next version starts from that older version"). The build is that
 *   version's (the workshop has it, or a subscription holds it); the working copy stays linked to the
 *   published tank, so Publish makes the next version after the newest one published.
 * - **subscribed**: the player is subscribed, and holds the version asked for (or no version was
 *   asked: the one held). Opens from the profile, with no network.
 * - **fetch**: the workshop must be asked: the tank is not in the library, or another version of
 *   it than the one held was named.
 */
export type WorkshopOpening =
  | { kind: 'own'; link: PublishedLink; tank: TankDesign; nextVersion: number }
  | {
      kind: 'own-version';
      link: PublishedLink;
      reference: WorkshopReference & { version: number };
      nextVersion: number;
    }
  | { kind: 'subscribed'; subscription: Subscription }
  | { kind: 'fetch'; reference: WorkshopReference };

/**
 * Whether "Open in editor" on a tank's page continues the tank (decision 214): the player's own
 * published tank opens as its working copy, the same as the address `?tank=<own id>` (`own`,
 * `own-version`), and Publish makes the next version. Own means the logged-in account is the
 * tank's publisher (so logged out, or as another account, the tank is someone else's and opens as
 * an unlinked copy, decision 179) and this device still holds the tank it published: the working
 * copy is the library tank, which another device's tank is not (UNCONFIRMED: a tank published on
 * another device opens as an unlinked copy here too).
 */
export function continuesOwnTank(
  profile: Pick<Profile, 'published' | 'tanks'>,
  accountId: string | null,
  tank: { id: string; publisher: { id: string | null } },
): boolean {
  return (
    accountId !== null && tank.publisher.id === accountId && ownPublished(profile, tank.id) !== null
  );
}

export function openWorkshopReference(
  profile: Pick<Profile, 'published' | 'tanks' | 'subscriptions'>,
  reference: WorkshopReference,
): WorkshopOpening {
  const own = ownPublished(profile, reference.id);
  if (own) {
    const nextVersion = own.link.version + 1;
    return reference.version === undefined
      ? { kind: 'own', ...own, nextVersion }
      : {
          kind: 'own-version',
          link: own.link,
          reference: { ...reference, version: reference.version },
          nextVersion,
        };
  }
  const held = profile.subscriptions.find((subscription) => subscription.id === reference.id);
  if (held && (reference.version === undefined || reference.version === held.version))
    return { kind: 'subscribed', subscription: held };
  return { kind: 'fetch', reference };
}
