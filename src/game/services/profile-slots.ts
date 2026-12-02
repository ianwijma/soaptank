/**
 * Profile slots in `localStorage`. A browser holds `SLOT_COUNT` profiles: slot 1 is stored under
 * the key `soaptank.profile.v1` (the key the single profile always used, so an existing player's
 * profile simply is slot 1), slots 2 to 6 under `soaptank.profile.v1.2` .. `.6`, and the slot
 * picked for play under `soaptank.profile.v1.selected`. Nothing is ever copied or moved.
 *
 * A slot's state is derived on every read and never stored: `empty` (a read succeeded and found
 * no record), `ok` (it loads), `broken` (it does not, with the reason) or `unavailable` (the read
 * itself threw, so nothing is known). Only `empty` allows a new record. A broken slot's text is
 * never written by anything here except an explicit delete; an unavailable slot is never written
 * or deleted. Every storage access sits in try/catch: a write that throws returns a failure.
 *
 * A running game is bound to the slot it loaded (see `loadSelectedProfile`): saves go there and
 * nowhere else, so another tab changing the selection cannot make this one overwrite a profile.
 */
import {
  PROFILE_UPGRADES,
  PROFILE_VERSION,
  type ProfileUpgradeStep,
} from '../core/profile-upgrade';
import {
  PROFILE_NAME_MAX,
  BUILTIN_TANK_IDS,
  defaultProfile,
  profileRecord,
} from '../core/profile-validation';
import { profileFromFile, profileToFile, readProfileValue } from '../core/profile-file';
import { MAX_LEVEL } from '../core/tiers';
import type { Profile } from '../core/types';

export const SLOT_COUNT = 6;
const BASE_KEY = 'soaptank.profile.v1';
const SELECTED_KEY = `${BASE_KEY}.selected`;
/** Slot 1 keeps the original key; the others append their number. */
const slotKey = (slot: number) => (slot === 1 ? BASE_KEY : `${BASE_KEY}.${slot}`);
const SLOTS = Array.from({ length: SLOT_COUNT }, (_, i) => i + 1);
const validSlot = (slot: unknown): slot is number =>
  typeof slot === 'number' && Number.isInteger(slot) && slot >= 1 && slot <= SLOT_COUNT;

export type BrokenReason = 'unreadable' | 'newer' | 'failed';
export interface SlotSummary {
  name: string;
  lastPlayed: number | null;
  /** The level a run starts at: the progression history length minus 1, between 0 and MAX_LEVEL. */
  highestLevel: number;
  /** The player's own saved tanks: the saved ones that are not built in. */
  savedTanks: number;
}
export type SlotInfo =
  | { slot: number; state: 'empty' }
  | { slot: number; state: 'unavailable' }
  | { slot: number; state: 'ok'; summary: SlotSummary }
  | { slot: number; state: 'broken'; reason: BrokenReason };
export type SlotResult = { ok: true } | { ok: false; reason: string };

/** Tests pass their own steps and version; the game uses the real chain. */
export interface Chain {
  steps: readonly ProfileUpgradeStep[];
  current: number;
}
const REAL: Chain = { steps: PROFILE_UPGRADES, current: PROFILE_VERSION };

type Inspection =
  | { state: 'empty' }
  | { state: 'unavailable' }
  | { state: 'ok'; profile: Profile; raw: string }
  | { state: 'broken'; reason: BrokenReason; raw: string };

const UNAVAILABLE = 'The browser would not let this profile be read.';
const NOT_STORED = 'The browser would not store the profile.';

/** Never throws, whatever the stored text is. */
function inspect(slot: number, chain: Chain): Inspection {
  let raw: string | null;
  try {
    raw = localStorage.getItem(slotKey(slot));
  } catch {
    return { state: 'unavailable' };
  }
  if (raw === null) return { state: 'empty' };
  if (typeof raw !== 'string') return { state: 'broken', reason: 'unreadable', raw: String(raw) };
  try {
    const read = readProfileValue(JSON.parse(raw), chain.steps, chain.current);
    if (read.ok) return { state: 'ok', profile: read.profile, raw };
    // A failed step is reported; the stored record is left as it is.
    if (read.reason === 'failed') console.error('Profile upgrade failed.', read.error);
    return { state: 'broken', reason: read.reason, raw };
  } catch {
    return { state: 'broken', reason: 'unreadable', raw };
  }
}

function write(slot: number, profile: Profile): boolean {
  try {
    localStorage.setItem(slotKey(slot), JSON.stringify(profileRecord(profile)));
    return true;
  } catch {
    return false;
  }
}

/** The number stored as the selection, if it is a slot. It may point at a slot that is not ok. */
function storedSelection(): number | null {
  try {
    const n = Number(localStorage.getItem(SELECTED_KEY));
    return validSlot(n) ? n : null;
  } catch {
    return null;
  }
}

/**
 * The slot the game plays: the selected one if it is `ok`, else the first `ok` slot, else the
 * first empty one. Null when no slot can be used (all broken or unavailable).
 */
function activeSlot(chain: Chain): { slot: number; found: Inspection } | null {
  const selected = storedSelection();
  if (selected) {
    const found = inspect(selected, chain);
    if (found.state === 'ok') return { slot: selected, found };
  }
  let empty: number | null = null;
  for (const slot of SLOTS) {
    const found = inspect(slot, chain);
    if (found.state === 'ok') return { slot, found };
    if (found.state === 'empty' && empty === null) empty = slot;
  }
  return empty === null ? null : { slot: empty, found: { state: 'empty' } };
}

function summarize(profile: Profile): SlotSummary {
  return {
    name: profile.name,
    lastPlayed: profile.lastPlayed,
    highestLevel: Math.min(MAX_LEVEL, Math.max(0, profile.progression.length - 1)),
    savedTanks: profile.tanks.filter((tank) => !BUILTIN_TANK_IDS.has(tank.id)).length,
  };
}

/** The six slots with their state, read fresh. Never throws. */
export function listSlots(chain: Chain = REAL): SlotInfo[] {
  return SLOTS.map((slot): SlotInfo => {
    const found = inspect(slot, chain);
    if (found.state === 'ok') return { slot, state: 'ok', summary: summarize(found.profile) };
    if (found.state === 'broken') return { slot, state: 'broken', reason: found.reason };
    return { slot, state: found.state };
  });
}

/** The selected slot, or null when none is selected or it is empty, broken or unavailable. */
export function getSelectedSlot(chain: Chain = REAL): number | null {
  const selected = storedSelection();
  return selected && inspect(selected, chain).state === 'ok' ? selected : null;
}

/**
 * Selects a slot for play and stamps `lastPlayed`. An empty slot gets a new default profile.
 * Broken and unavailable slots are refused and left as they are. The record is written first,
 * then the selection; if the selection cannot be written the record is put back as it was (an
 * empty slot is emptied again) and the result is a failure.
 */
export function selectSlot(
  slot: number,
  now: number = Date.now(),
  chain: Chain = REAL,
): SlotResult {
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  const found = inspect(slot, chain);
  if (found.state === 'unavailable') return { ok: false, reason: UNAVAILABLE };
  if (found.state === 'broken')
    return { ok: false, reason: 'This profile cannot be loaded, so it cannot be selected.' };
  const profile = found.state === 'ok' ? found.profile : defaultProfile();
  if (!write(slot, { ...profile, lastPlayed: now })) return { ok: false, reason: NOT_STORED };
  try {
    localStorage.setItem(SELECTED_KEY, String(slot));
  } catch {
    try {
      if (found.state === 'ok') localStorage.setItem(slotKey(slot), found.raw);
      else localStorage.removeItem(slotKey(slot));
    } catch {
      // Best effort: the slot keeps what was written, and the selection is unchanged.
    }
    return { ok: false, reason: 'The browser would not store the selection.' };
  }
  return { ok: true };
}

/** The slot a loaded game is bound to, and whether that slot held a record when it loaded. */
let session: { slot: number; hadRecord: boolean } | null = null;

/** Forgets the bound slot: nothing is saved until the next load. For a fresh start and tests. */
export function endSession() {
  session = null;
}

/**
 * The profile the game plays and the slot it came from (see `activeSlot`), which the game is then
 * bound to until the next load. A default profile in memory, with slot null, when no slot can be
 * used or storage is blocked; such a session never saves. Loading never writes.
 */
export function loadSelectedProfile(chain: Chain = REAL): {
  profile: Profile;
  slot: number | null;
} {
  session = null;
  const active = activeSlot(chain);
  if (!active) return { profile: defaultProfile(), slot: null };
  session = { slot: active.slot, hadRecord: active.found.state === 'ok' };
  return {
    profile: active.found.state === 'ok' ? active.found.profile : defaultProfile(),
    slot: active.slot,
  };
}

/**
 * Saves into the slot the last load bound to, and only there. Refused (false) when nothing was
 * loaded, the load found no usable slot, or that slot changed since: it is broken, unavailable or
 * was emptied elsewhere (a delete is respected), or it was empty at load and someone else has
 * filled it since. False too when storage fails.
 */
export function saveSelectedProfile(profile: Profile, chain: Chain = REAL): boolean {
  if (!session) return false;
  const found = inspect(session.slot, chain);
  if (found.state !== (session.hadRecord ? 'ok' : 'empty')) return false;
  if (!write(session.slot, profile)) return false;
  session.hadRecord = true;
  return true;
}

/** Saves into a given slot; refused for a broken or unavailable slot or a bad number. */
export function saveSlot(slot: number, profile: Profile, chain: Chain = REAL): boolean {
  if (!validSlot(slot)) return false;
  const state = inspect(slot, chain).state;
  return state === 'ok' || state === 'empty' ? write(slot, profile) : false;
}

/** Renames an `ok` slot. The name is trimmed and must be 1 to 40 characters. */
export function renameSlot(slot: number, name: string, chain: Chain = REAL): SlotResult {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > PROFILE_NAME_MAX)
    return { ok: false, reason: `A name has 1 to ${PROFILE_NAME_MAX} characters.` };
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  const found = inspect(slot, chain);
  if (found.state !== 'ok')
    return { ok: false, reason: 'Only a profile that loads can be renamed.' };
  return write(slot, { ...found.profile, name: trimmed })
    ? { ok: true }
    : { ok: false, reason: NOT_STORED };
}

/** Copies an `ok` slot into the first empty slot. Refused when none is empty. */
export function duplicateSlot(
  slot: number,
  chain: Chain = REAL,
): { ok: true; slot: number } | { ok: false; reason: string } {
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  const source = inspect(slot, chain);
  if (source.state !== 'ok')
    return { ok: false, reason: 'Only a profile that loads can be copied.' };
  const target = SLOTS.find((n) => inspect(n, chain).state === 'empty');
  if (!target) return { ok: false, reason: 'Every slot is in use.' };
  return write(target, source.profile)
    ? { ok: true, slot: target }
    : { ok: false, reason: NOT_STORED };
}

/**
 * Deletes a slot's record, whatever its state except unavailable (refused: nothing is known about
 * it). Deleting the selected slot unselects it first; if that fails nothing is removed.
 */
export function deleteSlot(slot: number, chain: Chain = REAL): boolean {
  if (!validSlot(slot)) return false;
  if (inspect(slot, chain).state === 'unavailable') return false;
  try {
    if (Number(localStorage.getItem(SELECTED_KEY)) === slot) localStorage.removeItem(SELECTED_KEY);
    localStorage.removeItem(slotKey(slot));
    return true;
  } catch {
    return false;
  }
}

/** A profile name as a file name: lower case, runs of other characters become one `-`. */
export function profileFileName(name: string): string {
  const safe = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${safe || 'profile'}.soapprofile`;
}

/**
 * The file for an `ok` slot. A `broken` slot gives its stored text byte for byte, named
 * `profile-<slot>-broken.soapprofile`, so it can be kept before it is deleted. Null for an
 * empty or unavailable slot. The browser download itself is not done here.
 */
export function exportSlot(
  slot: number,
  chain: Chain = REAL,
): { filename: string; text: string } | null {
  if (!validSlot(slot)) return null;
  const found = inspect(slot, chain);
  if (found.state === 'broken')
    return { filename: `profile-${slot}-broken.soapprofile`, text: found.raw };
  if (found.state !== 'ok') return null;
  return { filename: profileFileName(found.profile.name), text: profileToFile(found.profile) };
}

/** Stores a `.soapprofile` text in an empty slot. A bad file or a used slot changes nothing. */
export function importIntoSlot(slot: number, text: string, chain: Chain = REAL): SlotResult {
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  const state = inspect(slot, chain).state;
  if (state === 'unavailable') return { ok: false, reason: UNAVAILABLE };
  if (state !== 'empty')
    return { ok: false, reason: 'A file can only be loaded into an empty slot.' };
  const read = profileFromFile(text, chain.steps, chain.current);
  if (!read.ok) return read;
  return write(slot, read.profile) ? { ok: true } : { ok: false, reason: NOT_STORED };
}
