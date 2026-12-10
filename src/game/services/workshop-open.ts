import { openWorkshopReference } from '../core/workshop-open';
import { subscriptionOf } from '../core/subscriptions';
import type { Profile, TankDesign } from '../core/types';
import type { WorkshopTank } from '../core/workshop-api';
import type { WorkshopReference } from '../core/workshop-reference';
import { subscriptionDesign } from './workshop-library';
import { WorkshopError, workshop, type WorkshopClient } from './workshop-client';

/**
 * The tank an editor or arena address names (`?tank=<id>[&version=<n>]`, decision 3; plan G8),
 * brought to the game as a design. What the profile holds opens with no network; only a tank or a
 * version the player does not hold asks the workshop, once, and fails in words the screen can show.
 */

export type WorkshopLoad =
  | {
      status: 'ready';
      /** Where it came from: the player's own published tank, a subscription, or the workshop. */
      source: 'own' | 'own-version' | 'subscribed' | 'workshop';
      /**
       * The tank as a design. An own tank is the library tank itself; an own tank's older version
       * (`own-version`) is that version's build, as a copy.
       */
      design: TankDesign;
      /** The version this is (the latest published one for an own tank). */
      version: number;
      /** An own tank only: the version its working copy will be when it is published. */
      nextVersion?: number;
      /**
       * An own tank (and its older versions): the workshop id of the published tank the editor stays
       * linked to, so its Publish makes the next version of it.
       */
      publishedId?: string;
    }
  | { status: 'unavailable'; reason: 'not-found' | 'offline' | 'unreadable'; message: string };

/** What a link says when the workshop has no such tank (it never had one, or it was removed). */
export const WORKSHOP_TANK_GONE =
  'This tank is not in the workshop (it was removed, or the link is wrong), so the link opens a new tank.';
/** What a link says when the workshop cannot be reached and the library does not hold the tank. */
export const WORKSHOP_TANK_OFFLINE =
  'This tank is not in your library and the workshop cannot be reached now, so the link opens a new tank. Try again when you are online.';
const WORKSHOP_TANK_UNREADABLE =
  'This tank cannot be read by this version of the game, so the link opens a new tank.';

/** The subscription that holds this very version of the tank (no network is needed for it). */
function heldVersion(profile: Pick<Profile, 'subscriptions'>, id: string, version: number) {
  return profile.subscriptions.find(
    (subscription) => subscription.id === id && subscription.version === version,
  );
}

/**
 * The design of an own tank's older version as the tank page's "Open in editor" opens it (decision
 * 214): the very design the address `?tank=<id>&version=<n>` makes (`loadWorkshopTank`), so the
 * draft of the unsaved work (kept under the design's id, name and build) is found again by a reload.
 * A subscription that holds the version is the source (its name and publisher as they were kept),
 * else the page's own tank at that version, which is what the address fetches.
 */
export function ownVersionDesign(
  profile: Pick<Profile, 'subscriptions'>,
  tank: WorkshopTank,
): TankDesign | null {
  return subscriptionDesign(
    heldVersion(profile, tank.id, tank.version.version) ?? subscriptionOf(tank),
  );
}

export async function loadWorkshopTank(
  profile: Pick<Profile, 'published' | 'tanks' | 'subscriptions'>,
  reference: WorkshopReference,
  client: () => WorkshopClient = workshop,
): Promise<WorkshopLoad> {
  const opening = openWorkshopReference(profile, reference);
  if (opening.kind === 'own')
    return {
      status: 'ready',
      source: 'own',
      design: opening.tank,
      version: opening.link.version,
      nextVersion: opening.nextVersion,
      // The editor follows this published tank by its workshop id, as for an older version: the
      // library tank's own id is not what links it (`editedLink`).
      publishedId: opening.link.id,
    };
  // An own tank's older version: its build, from a subscription that holds that very version (no
  // network) or from the workshop, linked to the published tank. The profile's library tank is the
  // working copy of the NEXT version and is not that older build.
  if (opening.kind === 'own-version') {
    const held = heldVersion(profile, opening.reference.id, opening.reference.version);
    const heldDesign = held && subscriptionDesign(held);
    if (held && heldDesign)
      return {
        status: 'ready',
        source: 'own-version',
        design: heldDesign,
        version: held.version,
        nextVersion: opening.nextVersion,
        publishedId: opening.link.id,
      };
    const fetched = await fetchDesign(opening.reference, client);
    return fetched.status === 'ready'
      ? {
          status: 'ready',
          source: 'own-version',
          design: fetched.design,
          version: fetched.version,
          nextVersion: opening.nextVersion,
          publishedId: opening.link.id,
        }
      : fetched;
  }
  if (opening.kind === 'subscribed') {
    const design = subscriptionDesign(opening.subscription);
    return design
      ? { status: 'ready', source: 'subscribed', design, version: opening.subscription.version }
      : { status: 'unavailable', reason: 'unreadable', message: WORKSHOP_TANK_UNREADABLE };
  }
  const fetched = await fetchDesign(opening.reference, client);
  return fetched.status === 'ready' ? { ...fetched, source: 'workshop' } : fetched;
}

/** The tank (at a version, or the latest) asked of the workshop, as a design. */
async function fetchDesign(
  reference: WorkshopReference,
  client: () => WorkshopClient,
): Promise<
  | { status: 'ready'; source: 'workshop'; design: TankDesign; version: number }
  | Extract<WorkshopLoad, { status: 'unavailable' }>
> {
  let tank;
  try {
    tank = await client().tank(reference.id, reference.version);
  } catch (error) {
    // The workshop says "no such tank" (never there, or removed); anything else is "not now".
    return error instanceof WorkshopError && error.kind === 'not-found'
      ? { status: 'unavailable', reason: 'not-found', message: WORKSHOP_TANK_GONE }
      : { status: 'unavailable', reason: 'offline', message: WORKSHOP_TANK_OFFLINE };
  }
  const design = subscriptionDesign(subscriptionOf(tank));
  return design
    ? { status: 'ready', source: 'workshop', design, version: tank.version.version }
    : { status: 'unavailable', reason: 'unreadable', message: WORKSHOP_TANK_UNREADABLE };
}
