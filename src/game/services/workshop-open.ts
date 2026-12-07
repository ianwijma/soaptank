import { openWorkshopReference } from '../core/workshop-open';
import { subscriptionOf } from '../core/subscriptions';
import type { Profile, TankDesign } from '../core/types';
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
      source: 'own' | 'subscribed' | 'workshop';
      /** The tank as a design. An own tank is the library tank itself. */
      design: TankDesign;
      /** The version this is (the latest published one for an own tank). */
      version: number;
      /** An own tank only: the version its working copy will be when it is published. */
      nextVersion?: number;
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
    };
  if (opening.kind === 'subscribed') {
    const design = subscriptionDesign(opening.subscription);
    return design
      ? { status: 'ready', source: 'subscribed', design, version: opening.subscription.version }
      : { status: 'unavailable', reason: 'unreadable', message: WORKSHOP_TANK_UNREADABLE };
  }
  let tank;
  try {
    tank = await client().tank(opening.reference.id, opening.reference.version);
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
