import { BUILTIN_TANK_IDS, OWN_NAME_MAX, OWN_TANKS_MAX } from './profile-validation';
import type { TankDesign } from './types';

/**
 * What the game does around a Discord login that needs no browser (plan, workstream G, "Library",
 * "Other rules for addresses"; docs/backend-security.md, section 1): where the login comes back
 * to, the name Discord gave, and the offer to bring the tanks of this device into a new account.
 */

/**
 * The key of the fragment the server sends the player back with (`DISPLAY_NAME_KEY` in
 * `server/src/routes/discord.ts`). It carries the Discord display name for the placeholder names of
 * the import (decision 78) and nothing else.
 */
export const LOGIN_NAME_KEY = 'soaptank-login-name';

/** The most characters of the name the game takes (the server cuts it at 64 too). */
export const LOGIN_NAME_MAX = 64;

/** What the placeholder names start with when Discord gave no name. UNCONFIRMED wording. */
export const FALLBACK_USERNAME = 'My';

/**
 * How long after an account is made its first login still counts as "account creation" (decision
 * 14: the import is offered as part of it). The server tells when the account was made
 * (`createdAt`); a login within this many milliseconds of it is the one that made it. UNCONFIRMED
 * starting value.
 */
export const NEW_ACCOUNT_WINDOW_MS = 10 * 60 * 1000;

/** Where a login returns to: the area the player is in, without the query (the server's rule). */
const AREA = /^\/(?:(?:editor|library|arena|workshop)(?:\/[A-Za-z0-9_-]{1,64}){0,4})?$/;

/**
 * The path to hand the login as "the area to come back to": the page's own path if the server
 * knows it as an area, otherwise the menu. A query is not carried (the server never keeps one).
 */
export function loginReturnPath(pathname: string): string {
  const bare = pathname.split(/[?#]/, 1)[0] ?? '';
  const path = bare.length > 1 ? bare.replace(/\/+$/, '') : bare;
  return path.length <= 200 && AREA.test(path) ? path : '/';
}

/** The name as a person sees it: no control or direction characters, at most 64 characters. */
function plainName(text: string): string | null {
  const cleaned = Array.from(text.replace(/[\p{Cc}\p{Cs}\p{Co}\p{Cf}]/gu, '').trim())
    .slice(0, LOGIN_NAME_MAX)
    .join('')
    .trim();
  return cleaned === '' ? null : cleaned;
}

/**
 * The login's name taken out of an address fragment. `hash` is `location.hash` (with the `#`). The
 * name is null when there is none or it is not usable; `rest` is the fragment without the name's
 * key, for the address to be written back. Anyone can write this fragment into a link by hand, so
 * the caller takes the name only right after a login it started itself, and shows it as text.
 */
export function takeLoginName(hash: string): { name: string | null; rest: string } {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const raw = params.get(LOGIN_NAME_KEY);
  if (raw === null) return { name: null, rest: hash };
  params.delete(LOGIN_NAME_KEY);
  const rest = params.toString();
  return { name: plainName(raw), rest: rest === '' ? '' : `#${rest}` };
}

/** Whether a login is the one that made the account. */
export function isNewAccount(account: { createdAt: number }, now: number): boolean {
  return now >= account.createdAt && now - account.createdAt <= NEW_ACCOUNT_WINDOW_MS;
}

/** One profile slot's own tanks, as the import reads them. */
export interface SlotTanks {
  slot: number;
  /** The profile's name. */
  name: string;
  /** The profile's id, when the reader has it (the sync holds the tanks of a declined offer back by it). */
  profileId?: string;
  tanks: readonly TankDesign[];
}

/** One tank the import offers, with the placeholder name it would get. */
export interface ImportItem {
  /** Where it comes from: the slot and the tank's id in that slot. */
  key: string;
  slot: number;
  slotName: string;
  /** The id of the profile the tank is in, when known. */
  profileId?: string;
  tank: TankDesign;
  name: string;
}

/** The tanks of all slots the player made themselves (never a built-in one), in slot order. */
export function importCandidates(slots: readonly SlotTanks[]): ImportItem[] {
  return slots.flatMap(({ slot, name, profileId, tanks }) =>
    tanks
      .filter((tank) => !BUILTIN_TANK_IDS.has(tank.id))
      .map((tank) => ({
        key: `${slot}:${tank.id}`,
        slot,
        slotName: name,
        profileId,
        tank,
        name: '',
      })),
  );
}

/**
 * The offer: every own tank of every slot, named `<username> tank 1`, `<username> tank 2`, and so
 * on in slot order, at most as many as an account library holds. The player can change each name.
 */
export function importOffer(
  slots: readonly SlotTanks[],
  username: string | null,
  limit = OWN_TANKS_MAX,
): ImportItem[] {
  const base = username?.trim() || FALLBACK_USERNAME;
  return importCandidates(slots)
    .slice(0, limit)
    .map((item, index) => ({ ...item, name: placeholderName(base, index + 1) }));
}

/** `<username> tank <n>`, the username cut so the whole name stays within a library name. */
export function placeholderName(username: string, n: number): string {
  const tail = ` tank ${n}`;
  // The game measures a name in UTF-16 units (`name.length`), so an emoji counts for two.
  const room = Math.max(1, OWN_NAME_MAX - tail.length);
  let head = '';
  for (const letter of username) {
    if (head.length + letter.length > room) break;
    head += letter;
  }
  return `${head}${tail}`;
}
