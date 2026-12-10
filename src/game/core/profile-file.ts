/**
 * The `.soapprofile` file: readable JSON text, exactly the stored profile record (indented by
 * 2 spaces). Pure: no storage, no browser code. Loading a stored record and reading a file share
 * `readProfileValue`, so both run the same upgrade steps and the same validation.
 */
import {
  PROFILE_UPGRADES,
  PROFILE_VERSION,
  upgradeProfile,
  type ProfileUpgradeStep,
} from './profile-upgrade';
import { profileRecord, validateProfile } from './profile-validation';
import type { Profile } from './types';

/**
 * A file above this many characters is refused before it is parsed. It is the one import limit,
 * set so that a profile fits once exported (indented), counting the fields the validation caps:
 *   designs   = 200 tanks + 9 progression entries (the caps in `validateProfile`)      = 209
 *   one part  = 5 numbers (at most 24 characters each, with key, indent and comma, ~46)
 *               + key, type and braces, budgeted at 400 characters in all
 *   one design = 400 parts x 400 + sourceCode (at most 200,000) + id, name, author and
 *               the other fields (budgeted 4,096)                                       = 364,096
 *   total     = 209 x 364,096 = 76.1 million characters, so 80 million.
 * Known limit: this bound covers only the fields the validation caps. Extra fields are not
 * capped (a hand-edited design may carry large ones; the validation keeps a design as it is), nor
 * are strings it leaves open (design id, author, a part's key). So a hand-edited file within the
 * limit can still hold more than the estimate, and a file near 80 million characters is slow to
 * parse. What gets stored is bounded in practice by the `localStorage` quota.
 */
export const PROFILE_FILE_MAX_CHARS = 80 * 1000 * 1000;

export type ProfileRead =
  | { ok: true; profile: Profile }
  | { ok: false; reason: 'unreadable' | 'newer' | 'failed'; error?: unknown };

/** Upgrades a parsed record step by step, then validates it into a `Profile`. */
export function readProfileValue(
  value: unknown,
  steps: readonly ProfileUpgradeStep[] = PROFILE_UPGRADES,
  current: number = PROFILE_VERSION,
): ProfileRead {
  const upgraded = upgradeProfile(value, steps, current);
  if (!upgraded.ok) return upgraded;
  return { ok: true, profile: validateProfile(upgraded.value, current) };
}

/** The text of a profile file: the stored record, 2-space indented. */
export function profileToFile(profile: Profile): string {
  return JSON.stringify(profileRecord(profile), null, 2);
}

export type ProfileFileRead = { ok: true; profile: Profile } | { ok: false; reason: string };

/** Reads a profile file of this or an older version. Never throws; `reason` is plain English. */
export function profileFromFile(
  text: string,
  steps: readonly ProfileUpgradeStep[] = PROFILE_UPGRADES,
  current: number = PROFILE_VERSION,
): ProfileFileRead {
  if (text.length > PROFILE_FILE_MAX_CHARS)
    return {
      ok: false,
      reason: `This file is too big to be a profile (the limit is ${PROFILE_FILE_MAX_CHARS / 1_000_000} MB).`,
    };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'This file is not valid JSON text, so it is not a profile.' };
  }
  const read = readProfileValue(value, steps, current);
  // A dismissed pointer stays behind: an imported profile with an unset action points it out.
  if (read.ok) return { ok: true, profile: { ...read.profile, unsetKeysNoticeDismissed: false } };
  if (read.reason === 'newer')
    return { ok: false, reason: 'This profile was written by a newer version of the game.' };
  if (read.reason === 'failed')
    return {
      ok: false,
      reason: 'This profile is from an older version and could not be upgraded.',
    };
  return { ok: false, reason: 'This file is not a profile.' };
}
