/**
 * Profile slots in `localStorage`. A browser holds `SLOT_COUNT` profiles: slot n is stored under
 * `soaptank.profile.v1.<n>` (the `.v1` is the key family, not the profile version), the slot
 * picked for play under `soaptank.profile.v1.selected`.
 *
 * A slot's state is derived on every read and never stored: `empty` (no record), `ok` (it
 * loads) or `broken` (it does not, with the reason). A broken slot's text is never written by
 * anything here except an explicit delete. Every storage access sits in try/catch: a read that
 * throws counts as empty, a write that throws returns a failure.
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
const LEGACY_KEY = 'soaptank.profile.v1';
const SELECTED_KEY = `${LEGACY_KEY}.selected`;
const slotKey = (slot: number) => `${LEGACY_KEY}.${slot}`;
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
  | { state: 'ok'; profile: Profile }
  | { state: 'broken'; reason: BrokenReason };

function inspect(slot: number, chain: Chain): Inspection {
  let raw: string | null;
  try {
    raw = localStorage.getItem(slotKey(slot));
  } catch {
    return { state: 'empty' };
  }
  if (raw === null) return { state: 'empty' };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { state: 'broken', reason: 'unreadable' };
  }
  const read = readProfileValue(value, chain.steps, chain.current);
  if (read.ok) return { state: 'ok', profile: read.profile };
  // A failed step is reported; the stored record is left as it is.
  if (read.reason === 'failed') console.error('Profile upgrade failed.', read.error);
  return { state: 'broken', reason: read.reason };
}

/** The old single-profile key moves to slot 1 once, unchanged, and is removed after that write. */
function adoptLegacy() {
  try {
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy === null || localStorage.getItem(slotKey(1)) !== null) return;
    localStorage.setItem(slotKey(1), legacy);
  } catch {
    return;
  }
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // The copy in slot 1 is what counts from now on; the next read leaves the old key alone.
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

/** The number stored as the selection, if it is a slot. It may point at a broken slot. */
function storedSelection(): number | null {
  try {
    const n = Number(localStorage.getItem(SELECTED_KEY));
    return validSlot(n) ? n : null;
  } catch {
    return null;
  }
}

/**
 * The slot the game plays: the selected one unless it is broken, else the first `ok` slot, else
 * the first empty one. Null only when all six are broken.
 */
function activeSlot(chain: Chain): { slot: number; found: Inspection } | null {
  const selected = storedSelection();
  if (selected) {
    const found = inspect(selected, chain);
    if (found.state !== 'broken') return { slot: selected, found };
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

/** The six slots with their state, read fresh. */
export function listSlots(chain: Chain = REAL): SlotInfo[] {
  adoptLegacy();
  return SLOTS.map((slot): SlotInfo => {
    const found = inspect(slot, chain);
    if (found.state === 'ok') return { slot, state: 'ok', summary: summarize(found.profile) };
    return found.state === 'broken'
      ? { slot, state: 'broken', reason: found.reason }
      : { slot, state: 'empty' };
  });
}

/** The selected slot, or null when none is selected (or it is broken). */
export function getSelectedSlot(chain: Chain = REAL): number | null {
  adoptLegacy();
  const selected = storedSelection();
  return selected && inspect(selected, chain).state !== 'broken' ? selected : null;
}

/**
 * Selects a slot for play and stamps `lastPlayed`. An empty slot gets a new default profile.
 * A broken slot is refused and left as it is.
 */
export function selectSlot(
  slot: number,
  now: number = Date.now(),
  chain: Chain = REAL,
): SlotResult {
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  adoptLegacy();
  const found = inspect(slot, chain);
  if (found.state === 'broken')
    return { ok: false, reason: 'This profile cannot be loaded, so it cannot be selected.' };
  const profile = found.state === 'ok' ? found.profile : defaultProfile();
  if (!write(slot, { ...profile, lastPlayed: now }))
    return { ok: false, reason: 'The browser would not store the profile.' };
  try {
    localStorage.setItem(SELECTED_KEY, String(slot));
  } catch {
    return { ok: false, reason: 'The browser would not store the selection.' };
  }
  return { ok: true };
}

/**
 * The profile the game plays (see `activeSlot`); a default one in memory when the slot is empty,
 * all slots are broken or storage is blocked. Loading never writes (but see `adoptLegacy`).
 */
export function loadSelectedProfile(chain: Chain = REAL): Profile {
  adoptLegacy();
  const active = activeSlot(chain);
  return active?.found.state === 'ok' ? active.found.profile : defaultProfile();
}

/** Saves into the slot the game plays. False when storage fails or every slot is broken. */
export function saveSelectedProfile(profile: Profile, chain: Chain = REAL): boolean {
  adoptLegacy();
  const active = activeSlot(chain);
  return active ? write(active.slot, profile) : false;
}

/** Saves into a given slot; refused for a broken slot or a bad number. */
export function saveSlot(slot: number, profile: Profile, chain: Chain = REAL): boolean {
  if (!validSlot(slot)) return false;
  adoptLegacy();
  return inspect(slot, chain).state === 'broken' ? false : write(slot, profile);
}

/** Renames an `ok` slot. The name is trimmed and must be 1 to 40 characters. */
export function renameSlot(slot: number, name: string, chain: Chain = REAL): SlotResult {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > PROFILE_NAME_MAX)
    return { ok: false, reason: `A name has 1 to ${PROFILE_NAME_MAX} characters.` };
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  adoptLegacy();
  const found = inspect(slot, chain);
  if (found.state !== 'ok')
    return { ok: false, reason: 'Only a profile that loads can be renamed.' };
  return write(slot, { ...found.profile, name: trimmed })
    ? { ok: true }
    : { ok: false, reason: 'The browser would not store the profile.' };
}

/** Copies an `ok` slot into the first empty slot. Refused when none is empty. */
export function duplicateSlot(
  slot: number,
  chain: Chain = REAL,
): { ok: true; slot: number } | { ok: false; reason: string } {
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  adoptLegacy();
  const source = inspect(slot, chain);
  if (source.state !== 'ok')
    return { ok: false, reason: 'Only a profile that loads can be copied.' };
  const target = SLOTS.find((n) => inspect(n, chain).state === 'empty');
  if (!target) return { ok: false, reason: 'Every slot is in use.' };
  return write(target, source.profile)
    ? { ok: true, slot: target }
    : { ok: false, reason: 'The browser would not store the profile.' };
}

/** Deletes a slot's record, whatever its state. Deleting the selected slot unselects it. */
export function deleteSlot(slot: number): boolean {
  if (!validSlot(slot)) return false;
  try {
    localStorage.removeItem(slotKey(slot));
    if (storedSelection() === slot) localStorage.removeItem(SELECTED_KEY);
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

/** The file for an `ok` slot, or null. The browser download itself is not done here. */
export function exportSlot(
  slot: number,
  chain: Chain = REAL,
): { filename: string; text: string } | null {
  if (!validSlot(slot)) return null;
  adoptLegacy();
  const found = inspect(slot, chain);
  if (found.state !== 'ok') return null;
  return { filename: profileFileName(found.profile.name), text: profileToFile(found.profile) };
}

/** Stores a `.soapprofile` text in an empty slot. A bad file or a used slot changes nothing. */
export function importIntoSlot(slot: number, text: string, chain: Chain = REAL): SlotResult {
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  adoptLegacy();
  if (inspect(slot, chain).state !== 'empty')
    return { ok: false, reason: 'A file can only be loaded into an empty slot.' };
  const read = profileFromFile(text, chain.steps, chain.current);
  if (!read.ok) return read;
  return write(slot, read.profile)
    ? { ok: true }
    : { ok: false, reason: 'The browser would not store the profile.' };
}
