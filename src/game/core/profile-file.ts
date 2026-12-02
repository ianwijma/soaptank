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

/** A file above this many characters is refused before it is parsed. */
export const PROFILE_FILE_MAX_CHARS = 5 * 1024 * 1024;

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
    return { ok: false, reason: 'This file is too big to be a profile (the limit is 5 MB).' };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'This file is not valid JSON text, so it is not a profile.' };
  }
  const read = readProfileValue(value, steps, current);
  if (read.ok) return read;
  if (read.reason === 'newer')
    return { ok: false, reason: 'This profile was written by a newer version of the game.' };
  if (read.reason === 'failed')
    return {
      ok: false,
      reason: 'This profile is from an older version and could not be upgraded.',
    };
  return { ok: false, reason: 'This file is not a profile.' };
}
