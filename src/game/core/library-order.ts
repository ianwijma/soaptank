import type { Subscription } from './subscriptions';
import { codeTankIdentity, tankIdentity } from './tank-identity';
import type { Profile, TankDesign } from './types';

/**
 * The order of My tanks (decision 140): the tank last changed or added first, the player's own
 * tanks and the subscribed ones mixed. Pure data: the screen only draws this list.
 *
 * Each entry has a key, and the profile keeps when the entry was last changed or added
 * (`Profile.libraryChanged`, milliseconds). Entries with no stamp (tanks of a profile from before
 * the stamps) count as oldest, and entries with the same stamp keep the order of their lists, the
 * later one first: a tank saved or subscribed later is nearer the end of its list.
 */

export type LibraryEntry =
  | { kind: 'own'; key: string; tank: TankDesign }
  | { kind: 'subscribed'; key: string; subscription: Subscription };

/** The key of an own tank (a tank id, never one of a workshop tank). */
export const ownKey = (id: string): string => `own:${id}`;
/** The key of a subscribed tank: the workshop's id, whatever version is held. */
export const subscribedKey = (id: string): string => `workshop:${id}`;

/** The most stamps a profile keeps: every own tank and every subscription can have one. */
export const LIBRARY_STAMPS_MAX = 400;

/** Every library entry, the one last changed or added first. */
export function libraryOrder(
  profile: Pick<Profile, 'tanks' | 'subscriptions' | 'libraryChanged'>,
): LibraryEntry[] {
  const entries: LibraryEntry[] = [
    ...profile.tanks.map((tank): LibraryEntry => ({ kind: 'own', key: ownKey(tank.id), tank })),
    ...profile.subscriptions.map((subscription): LibraryEntry => ({
      kind: 'subscribed',
      key: subscribedKey(subscription.id),
      subscription,
    })),
  ];
  const stamp = (entry: LibraryEntry) => profile.libraryChanged[entry.key] ?? 0;
  // Later in the lists first, then a stable sort by stamp: equal stamps keep that order.
  return entries.reverse().sort((a, b) => stamp(b) - stamp(a));
}

/**
 * The entries the library screen shows (docs/decisions.md 179): of the tanks that are the same tank
 * (same roles and parts, whatever the name) one is shown, the first own entry in the given order,
 * else the first subscribed one. An entry whose identity cannot be made is always shown. Nothing is
 * deleted or unsubscribed; when the shown copy goes, the next one shows. The order is kept.
 */
export function visibleLibrary(entries: readonly LibraryEntry[]): LibraryEntry[] {
  const identityOf = (entry: LibraryEntry) =>
    entry.kind === 'own' ? tankIdentity(entry.tank) : codeTankIdentity(entry.subscription.code);
  const chosen = new Map<string, LibraryEntry>();
  for (const entry of entries) {
    const identity = identityOf(entry);
    if (identity === undefined) continue;
    const held = chosen.get(identity);
    if (!held || (held.kind === 'subscribed' && entry.kind === 'own')) chosen.set(identity, entry);
  }
  return entries.filter((entry) => {
    const identity = identityOf(entry);
    return identity === undefined || chosen.get(identity) === entry;
  });
}

/**
 * The keys of the entries that are shown, in the library and in play (decision 179): play uses the
 * same copy of a tank that the library shows.
 */
export function keptLibraryKeys(
  profile: Pick<Profile, 'tanks' | 'subscriptions' | 'libraryChanged'>,
): Set<string> {
  return new Set(visibleLibrary(libraryOrder(profile)).map((entry) => entry.key));
}

/**
 * The profile with an entry marked as changed or added at `now`. The stamps of entries that are
 * gone are dropped, so the record never grows past the library.
 */
export function stampLibrary(profile: Profile, key: string, now: number): Profile {
  const alive = new Set([
    ...profile.tanks.map((tank) => ownKey(tank.id)),
    ...profile.subscriptions.map((subscription) => subscribedKey(subscription.id)),
  ]);
  const libraryChanged: Record<string, number> = {};
  for (const [held, at] of Object.entries(profile.libraryChanged))
    if (alive.has(held) && held !== key) libraryChanged[held] = at;
  if (alive.has(key)) libraryChanged[key] = now;
  return { ...profile, libraryChanged };
}

/**
 * A stored record of stamps: keys with a finite, non-negative time, at most `LIBRARY_STAMPS_MAX`.
 * With the library's tanks and subscriptions given, only the times of entries that exist stay.
 */
export function validLibraryChanged(
  value: unknown,
  tanks?: readonly TankDesign[],
  subscriptions?: readonly Subscription[],
): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const alive =
    tanks && subscriptions
      ? new Set([
          ...tanks.map((tank) => ownKey(tank.id)),
          ...subscriptions.map((held) => subscribedKey(held.id)),
        ])
      : null;
  const kept: Record<string, number> = {};
  let count = 0;
  for (const [key, at] of Object.entries(value)) {
    if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) continue;
    if (alive && !alive.has(key)) continue;
    if (count >= LIBRARY_STAMPS_MAX) break;
    kept[key] = at;
    count++;
  }
  return kept;
}
