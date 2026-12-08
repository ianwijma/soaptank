import type { WorkshopPackSummary } from './workshop-api';
import { newestPack } from './workshop-packs';

/**
 * Whether the main menu asks the workshop for the list of weekly packs at all. UNCONFIRMED: only a
 * player who has shown an interest in packs, one who opened the packs page before (`seen`) or holds
 * a pack (`installed`). A game that never opened the workshop's packs calls nothing on its own, as
 * the browser tests of the account, publishing and offline play pin (a call for every player is a
 * decision for the maintainer; it would also change those tests).
 */
export function asksForPacks(seen: string | null, installed: string | null): boolean {
  return seen !== null || installed !== null;
}

/**
 * The weekly pack the main menu advertises (workstream G, "Packs", "Advertised"): the date of the
 * newest pack when the player has not opened the packs page since it came out, else none.
 * `seen` is the newest week the player had in front of them when they last opened the packs page
 * (none: never). A newest pack with no tank in it is not advertised, as on Browse. `packs` is the
 * list as the workshop gives it (`usePackList`), so the menu and the workshop share one answer.
 */
export function unseenWeek(
  packs: readonly Pick<WorkshopPackSummary, 'week' | 'tanks'>[],
  seen: string | null,
): string | null {
  const newest = newestPack(packs as WorkshopPackSummary[]);
  if (newest === null || newest.tanks === 0) return null;
  return seen === null || newest.week > seen ? newest.week : null;
}

/** The week the packs page being opened puts away as seen: the newest one in the list, or none. */
export function weekToMarkSeen(packs: readonly Pick<WorkshopPackSummary, 'week'>[]): string | null {
  return packs.reduce<string | null>(
    (best, { week }) => (best === null || week > best ? week : best),
    null,
  );
}
