/**
 * Profile slots in `localStorage`. A browser holds up to `SLOT_COUNT` profiles (for now it plays
 * one: see `migrateToOneProfile` and `startOneProfile`): slot 1 is stored under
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
import type { Profile, TankDesign } from '../core/types';
import { removeEditorDrafts } from './editor-drafts';
import { runSaves } from './run-saves';
import { stampPreviewWrite } from './preview-stamp';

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
  /** The highest level the profile ever reached (stored with the profile; it never goes down). */
  highestLevel: number;
  /** The player's own saved tanks: the saved ones that are not built in. */
  savedTanks: number;
}
export type SlotInfo =
  | { slot: number; state: 'empty' }
  | { slot: number; state: 'unavailable' }
  | { slot: number; state: 'ok'; summary: SlotSummary }
  | { slot: number; state: 'broken'; reason: BrokenReason };
/** `changed` is set when the slot held something other than what the caller expected. */
export type SlotResult = { ok: true } | { ok: false; reason: string; changed?: boolean };
/**
 * What a caller saw in a slot when it listed it, to hand back with every request that acts on the
 * slot (play, rename, copy, download, delete): the request is refused when the slot holds something
 * else by then (see `matches`).
 * `ok` is a profile (by its id), `broken` is a stored text (byte for byte), `empty` is nothing.
 */
export type SlotExpectation =
  { state: 'empty' } | { state: 'ok'; id: string } | { state: 'broken'; raw: string };
export interface SlotReading {
  info: SlotInfo;
  /** Null for an unavailable slot: nothing is known about it, so nothing can be expected. */
  expect: SlotExpectation | null;
}
export type DeleteResult = { ok: true } | { ok: false; changed: boolean; reason: string };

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

/**
 * A fresh profile id. The random source lives here because the core must stay pure.
 * `crypto.randomUUID` is missing on a page served over plain http from another machine, so there
 * is a fallback; an id only has to differ from the other profiles in this browser.
 */
function newId(): string {
  try {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

/**
 * The id of a stored record that has none (one written before profiles had ids): made from its
 * text, so two tabs that load the same record agree on it and both can keep saving.
 */
function idFromText(raw: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 0x01000193);
  return `stored-${(hash >>> 0).toString(16).padStart(8, '0')}-${raw.length.toString(36)}`;
}

/** The text stored for a profile; one without an id gets a fresh one. Null if it cannot be made. */
function serialize(profile: Profile): string | null {
  try {
    const record = profile.id ? profile : { ...profile, id: newId() };
    return JSON.stringify(profileRecord(record));
  } catch {
    return null;
  }
}

function store(slot: number, text: string): boolean {
  try {
    localStorage.setItem(slotKey(slot), text);
    stampPreviewWrite();
    return true;
  } catch {
    return false;
  }
}

/** Writes a record; one without an id gets a fresh one (a save is the only time an id is stored). */
function write(slot: number, profile: Profile): boolean {
  const text = serialize(profile);
  return text !== null && store(slot, text);
}

const NOT_EMPTY = 'That slot is no longer empty.';
/** The slot that was started holds another profile by now (the loading screen has its own words for it). */
export const PROFILE_CHANGED = 'That profile changed. Choose again.';
const SLOT_CHANGED = 'That slot changed, so nothing was deleted.';
const SLOT_CHANGED_RENAME = 'That slot changed, so nothing was renamed.';
const SLOT_CHANGED_COPY = 'That slot changed, so nothing was copied.';

/**
 * Writes a new record into a slot that must be empty. The text is made first; the slot is then
 * read again immediately before the single `setItem`, and the write is refused if it is no longer
 * empty. localStorage has no transactions, so two tabs writing within the same instant can still
 * race; that is accepted.
 */
function writeIfEmpty(slot: number, profile: Profile, chain: Chain): SlotResult {
  const text = serialize(profile);
  if (text === null) return { ok: false, reason: NOT_STORED };
  if (inspect(slot, chain).state !== 'empty') return { ok: false, reason: NOT_EMPTY };
  return store(slot, text) ? { ok: true } : { ok: false, reason: NOT_STORED };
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
function activeSlot(
  chain: Chain,
): { slot: number; found: { state: 'empty' } | Extract<Inspection, { state: 'ok' }> } | null {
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
    highestLevel: profile.highestLevel,
    savedTanks: profile.tanks.filter((tank) => !BUILTIN_TANK_IDS.has(tank.id)).length,
  };
}

/** The identity of what an inspection found, in the form a caller hands back (see `deleteSlot`). */
function expectationOf(found: Inspection): SlotExpectation | null {
  if (found.state === 'empty') return { state: 'empty' };
  if (found.state === 'ok') return { state: 'ok', id: found.profile.id || idFromText(found.raw) };
  if (found.state === 'broken') return { state: 'broken', raw: found.raw };
  return null;
}

/** Whether a slot's contents are what the caller expected (see `SlotExpectation`). */
function matches(found: Inspection, expected: SlotExpectation): boolean {
  const now = expectationOf(found);
  if (!now || now.state !== expected.state) return false;
  if (now.state === 'ok') return expected.state === 'ok' && now.id === expected.id;
  if (now.state === 'broken') return expected.state === 'broken' && now.raw === expected.raw;
  return true;
}

/** The six slots with their state and what a caller may expect of each, read fresh. Never throws. */
export function readSlots(chain: Chain = REAL): SlotReading[] {
  return SLOTS.map((slot): SlotReading => {
    const found = inspect(slot, chain);
    const expect = expectationOf(found);
    if (found.state === 'ok')
      return { info: { slot, state: 'ok', summary: summarize(found.profile) }, expect };
    if (found.state === 'broken')
      return { info: { slot, state: 'broken', reason: found.reason }, expect };
    return { info: { slot, state: found.state }, expect };
  });
}

/**
 * The tanks of every slot that loads, with the slot and the profile's name, read fresh and never
 * written: what the guest import at account creation offers (plan, "Library", decision 14). A
 * slot that is empty, broken or unavailable has none. Never throws.
 */
export function readSlotTanks(
  chain: Chain = REAL,
): { slot: number; name: string; profileId: string; tanks: readonly TankDesign[] }[] {
  return SLOTS.flatMap((slot) => {
    const found = inspect(slot, chain);
    return found.state === 'ok'
      ? [
          {
            slot,
            name: found.profile.name,
            profileId: found.profile.id,
            tanks: found.profile.tanks,
          },
        ]
      : [];
  });
}

/** The six slots with their state, read fresh. Never throws. */
export function listSlots(chain: Chain = REAL): SlotInfo[] {
  return readSlots(chain).map((reading) => reading.info);
}

/** What a slot holds right now, as an expectation; for a caller that did not list it before. */
export function slotExpectation(slot: number, chain: Chain = REAL): SlotExpectation | null {
  return validSlot(slot) ? expectationOf(inspect(slot, chain)) : null;
}

/** The selected slot, or null when none is selected or it is empty, broken or unavailable. */
export function getSelectedSlot(chain: Chain = REAL): number | null {
  const selected = storedSelection();
  return selected && inspect(selected, chain).state === 'ok' ? selected : null;
}

/**
 * The slot the player used last, even if it no longer loads (null: never selected, or deleted).
 * The selector needs it to tell "last used, now broken" from "nothing selected yet".
 */
export function getLastUsedSlot(): number | null {
  return storedSelection();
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
  const stamped = stampSlot(slot, now, chain);
  return stamped.ok ? { ok: true } : stamped;
}

/** `selectSlot`, giving the id of the record it left in the slot (so a caller need not read it again). */
function stampSlot(
  slot: number,
  now: number,
  chain: Chain,
): { ok: true; id: string } | { ok: false; reason: string } {
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  const found = inspect(slot, chain);
  if (found.state === 'unavailable') return { ok: false, reason: UNAVAILABLE };
  if (found.state === 'broken')
    return { ok: false, reason: 'This profile cannot be loaded, so it cannot be selected.' };
  const profile = found.state === 'ok' ? found.profile : defaultProfile();
  const id = profile.id || newId();
  if (!write(slot, { ...profile, id, lastPlayed: now })) return { ok: false, reason: NOT_STORED };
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
  return { ok: true, id };
}

/**
 * The slot a loaded game is bound to and which profile it holds there: `hadRecord` is whether the
 * slot held a record when it loaded, `storedId` the id that record had ('' for one without), and
 * `id` the id the session plays under (assigned at load when the record had none).
 */
let session: { slot: number; hadRecord: boolean; storedId: string; id: string } | null = null;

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
  return bind(active.slot, active.found);
}

/** Binds the session to a slot found `ok` or `empty` and returns what the game plays from it. */
function bind(
  slot: number,
  found: { state: 'empty' } | { state: 'ok'; profile: Profile; raw: string },
): { profile: Profile; slot: number } {
  const profile = found.state === 'ok' ? found.profile : defaultProfile();
  // A record without an id gets one in memory only; it is stored with the first normal save. A
  // stored record's id comes from its text, so a second tab on the same record gets the same one.
  const id = profile.id || (found.state === 'ok' ? idFromText(found.raw) : newId());
  session = { slot, hadRecord: found.state === 'ok', storedId: profile.id, id };
  return { profile: { ...profile, id }, slot };
}

/**
 * Loads exactly the given slot and binds the game to it: its profile if it loads, a new default
 * profile if it is empty. Null, and nothing bound, for a slot that is broken, unavailable, not a
 * slot, or holds anything other than `expected` (the profile id, or empty) by now: Play on Ann must
 * never open the Bob that replaced her. Unlike `loadSelectedProfile` it never looks at the shared
 * selection, which another tab can change at any moment: the caller carries the slot and the record
 * the player chose through whatever happens in between. Loading never writes.
 */
export function loadSlot(
  slot: number,
  expected: SlotExpectation,
  chain: Chain = REAL,
): { profile: Profile; slot: number } | null {
  session = null;
  if (!validSlot(slot)) return null;
  const found = inspect(slot, chain);
  if (found.state !== 'ok' && found.state !== 'empty') return null;
  if (!matches(found, expected)) return null;
  return bind(slot, found);
}

/** A game that plays on an in-memory default profile and never saves (nothing bound). */
export function loadInMemoryProfile(): Profile {
  session = null;
  return defaultProfile();
}

/** The id the bound game plays under, or null when nothing is bound. */
export function getSessionId(): string | null {
  return session ? session.id : null;
}

/**
 * The result of pressing Play on a slot. `saved` is false when the browser would not write the
 * record that stamps `lastPlayed` (or creates the profile): the game starts anyway and the player
 * is told that changes may not be saved. `slot` is null only when no slot can be read at all (an
 * in-memory profile). `expect` is what the slot holds after Play (the profile's id, or empty when a
 * new profile could not be written): the shell loads that record and nothing else.
 */
export type PlayChoice = { slot: number | null; saved: boolean; expect: SlotExpectation | null };

/**
 * Starts a slot from the selector, which names what it listed there (`expected`): selects it and
 * stamps it, but a failure to write does not stop the player. A slot that loads plays anyway; an
 * empty one whose creation cannot be written plays on, still bound to that empty slot, so a later
 * save can create the profile (see `saveSelectedProfile`). A slot that holds something else than
 * `expected` is refused (`changed`), and so are broken, unavailable and unknown slots.
 */
export function playSlot(
  slot: number,
  expected: SlotExpectation,
  now: number = Date.now(),
  chain: Chain = REAL,
): { ok: true; choice: PlayChoice } | { ok: false; reason: string; changed?: boolean } {
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  const found = inspect(slot, chain);
  if (found.state !== 'unavailable' && !matches(found, expected))
    return { ok: false, changed: true, reason: PROFILE_CHANGED };
  const picked = stampSlot(slot, now, chain);
  if (picked.ok) {
    // The record the stamp wrote, by the id it was written with (not read again: another tab may
    // have replaced it since, and that one must not be what the shell opens).
    return { ok: true, choice: { slot, saved: true, expect: { state: 'ok', id: picked.id } } };
  }
  if (found.state === 'ok' || found.state === 'empty')
    return { ok: true, choice: { slot, saved: false, expect: expected } };
  return picked;
}

/**
 * Saves into the slot the last load bound to, and only there. The slot is read immediately before
 * the write and the save is refused (false) unless it still holds the profile the load found: the
 * same id, or, for a slot that was empty at load, still nothing. So a slot that is now broken,
 * unavailable, emptied elsewhere (a delete is respected), filled by someone else, or holding a
 * different profile (deleted and imported again) is never overwritten. Nothing was loaded or no
 * usable slot is also refused, and so is a storage failure. A profile whose `id` is not the
 * session's is refused too: it belongs to another profile (a callback of a game that was left,
 * finishing after the player switched), and must never be stored under this one.
 *
 * A session that started on an empty slot stays "empty at load" until a save succeeds (a new
 * profile whose first write failed): a later save then creates the record if the slot is still
 * empty, and is refused if someone filled it meanwhile.
 *
 * Known limit: two tabs playing the SAME profile overwrite each other's whole profile (last save
 * wins), as before profile slots existed. The one exception is `highestLevel`, which a save never
 * lowers: the stored value is kept when it is higher than the one given.
 */
export function saveSelectedProfile(profile: Profile, chain: Chain = REAL): boolean {
  if (!session || profile.id !== session.id) return false;
  const found = inspect(session.slot, chain);
  let highest = profile.highestLevel;
  if (session.hadRecord) {
    if (found.state !== 'ok') return false;
    // The stored record is the one this session loaded, or the same one saved by another tab of
    // this game (which stored the id both tabs made from the old text).
    const stored = found.profile.id;
    if (stored !== session.storedId && stored !== session.id) return false;
    highest = Math.max(highest, found.profile.highestLevel);
  } else if (found.state !== 'empty') return false;
  const text = serialize({ ...profile, highestLevel: highest });
  if (text === null || !store(session.slot, text)) return false;
  session.hadRecord = true;
  session.storedId = session.id;
  return true;
}

/**
 * Saves into a given slot; refused for a broken or unavailable slot or a bad number. A profile
 * given without an id keeps the id the slot's record already has, so its identity does not change.
 */
export function saveSlot(slot: number, profile: Profile, chain: Chain = REAL): boolean {
  if (!validSlot(slot)) return false;
  const found = inspect(slot, chain);
  if (found.state === 'empty') return write(slot, profile);
  if (found.state !== 'ok') return false;
  const id = profile.id || found.profile.id || idFromText(found.raw);
  return write(slot, { ...profile, id });
}

/**
 * Renames an `ok` slot, but only the profile the caller named (`expected`): a replacement put in
 * the slot since is left alone (`changed`). The name is trimmed and must be 1 to 40 characters.
 */
export function renameSlot(
  slot: number,
  name: string,
  expected: SlotExpectation,
  chain: Chain = REAL,
): SlotResult {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > PROFILE_NAME_MAX)
    return { ok: false, reason: `A name has 1 to ${PROFILE_NAME_MAX} characters.` };
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  const found = inspect(slot, chain);
  if (!matches(found, expected)) return { ok: false, changed: true, reason: SLOT_CHANGED_RENAME };
  if (found.state !== 'ok')
    return { ok: false, reason: 'Only a profile that loads can be renamed.' };
  return write(slot, { ...found.profile, name: trimmed })
    ? { ok: true }
    : { ok: false, reason: NOT_STORED };
}

/**
 * Copies an `ok` slot into the first empty slot, but only the profile the caller named
 * (`expected`). Refused when none is empty.
 */
export function duplicateSlot(
  slot: number,
  expected: SlotExpectation,
  chain: Chain = REAL,
): { ok: true; slot: number } | { ok: false; reason: string; changed?: boolean } {
  if (!validSlot(slot)) return { ok: false, reason: 'There is no such slot.' };
  const source = inspect(slot, chain);
  if (!matches(source, expected)) return { ok: false, changed: true, reason: SLOT_CHANGED_COPY };
  if (source.state !== 'ok')
    return { ok: false, reason: 'Only a profile that loads can be copied.' };
  const target = SLOTS.find((n) => inspect(n, chain).state === 'empty');
  if (!target) return { ok: false, reason: 'Every slot is in use.' };
  // A copy is a different profile: it always gets a fresh id.
  const written = writeIfEmpty(target, { ...source.profile, id: newId() }, chain);
  return written.ok ? { ok: true, slot: target } : written;
}

/**
 * Deletes a slot's record, whatever its state except unavailable (refused: nothing is known about
 * it), but only if it still holds what the caller named: the profile id for an `ok` slot, the exact
 * stored text for a broken one. The player confirmed deleting that, not whatever another tab put
 * there since (a replacement uploaded into the same slot); the result then says `changed` and
 * nothing is removed. Deleting the selected slot unselects it first; if that fails nothing is
 * removed. If the removal of the record then fails, the selection is put back (best effort) and
 * the result is a failure.
 *
 * A deleted profile's run save and editor drafts are removed too. That is not waited for and a
 * failure is not reported: the profile is gone either way.
 */
export function deleteSlot(
  slot: number,
  expected: SlotExpectation,
  chain: Chain = REAL,
): DeleteResult {
  if (!validSlot(slot)) return { ok: false, changed: false, reason: 'There is no such slot.' };
  const found = inspect(slot, chain);
  if (found.state === 'unavailable') return { ok: false, changed: false, reason: UNAVAILABLE };
  if (!matches(found, expected)) return { ok: false, changed: true, reason: SLOT_CHANGED };
  let unselected = false;
  try {
    if (Number(localStorage.getItem(SELECTED_KEY)) === slot) {
      localStorage.removeItem(SELECTED_KEY);
      unselected = true;
    }
    localStorage.removeItem(slotKey(slot));
    runSaves.remove(slot);
    removeEditorDrafts(slot);
    return { ok: true };
  } catch {
    if (unselected) {
      try {
        localStorage.setItem(SELECTED_KEY, String(slot));
      } catch {
        // Best effort: the profile stays, unselected.
      }
    }
    return { ok: false, changed: false, reason: 'The browser would not delete the profile.' };
  }
}

// --- One profile per browser (decision 170) ----------------------------------------------------
// For now a browser has one profile: the slot that is active stays as the one profile and the
// other slots are deleted from the device, once. The storage keeps its shape (six slots, the
// selection, the bound session), so a later step can bring profiles back without a migration; the
// way to pick one is what left (the selector), not the way they are stored.

/** Written once the migration below has run: it never runs again. */
const ONE_KEY = `${BASE_KEY}.one`;

/**
 * What `migrateToOneProfile` did. `skipped` means nothing at all was deleted and nothing was
 * written, because something about the stored data was not as expected (`why` says what); it tries
 * again the next time. `failed` means the browser refused a removal, or another tab changed a slot
 * in the moments between the check and the removal, part way: the slots removed so far stay
 * removed, the active slot was never touched, and it finishes the next time.
 */
export type OneProfileMigration =
  | { state: 'already' }
  | { state: 'done'; kept: number | null; removed: number[] }
  | { state: 'skipped'; why: string }
  | { state: 'failed'; removed: number[] };

/**
 * The slot the selection key names when it holds a slot number and nothing else (`'5'`, not `'05'`
 * or `'5.0'`); null when it names nothing, and 'unreadable' when the browser would not say.
 */
function selectedSlotExactly(): number | null | 'unreadable' {
  try {
    const text = localStorage.getItem(SELECTED_KEY);
    const n = Number(text);
    return text !== null && validSlot(n) && String(n) === text ? n : null;
  } catch {
    return 'unreadable';
  }
}

/**
 * Keeps the one profile and deletes the others from this device, once (decision 170). The profile
 * that stays is the one the game would have played: the selected slot. Everything of it (its
 * record, its run save, its drafts, the selection) is left exactly as it is: nothing is written to
 * it, not even a stamp.
 *
 * Every slot is read first, and anything unexpected makes it do nothing at all and leave the data
 * as it is (`skipped`): a slot that is broken or cannot be read (a profile written by a newer
 * game, say, is not ours to delete), a selection that does not name a profile that loads while
 * more than one does (which one is "the" profile is not known), or storage that cannot be read.
 * Before the first removal every slot is read again, and nothing is removed unless all of them,
 * and the one that stays, still hold what was read; each is read once more just before its own
 * removal. With zero or one profile nothing is removed and the migration is done.
 *
 * A removed slot's run save and editor drafts go with it, as in `deleteSlot`. The sync links of
 * its profile (they are keyed by profile id) stay in the browser; they link nothing any more.
 */
export function migrateToOneProfile(chain: Chain = REAL): OneProfileMigration {
  try {
    if (localStorage.getItem(ONE_KEY) !== null) return { state: 'already' };
  } catch {
    return { state: 'skipped', why: 'The browser would not let the migration marker be read.' };
  }
  const seen = SLOTS.map((slot) => ({ slot, found: inspect(slot, chain) }));
  const unreadable = seen.find(({ found }) => found.state === 'unavailable');
  if (unreadable) return { state: 'skipped', why: `Slot ${unreadable.slot} cannot be read.` };
  const broken = seen.find(({ found }) => found.state === 'broken');
  if (broken)
    return { state: 'skipped', why: `Slot ${broken.slot} holds a profile that cannot be loaded.` };
  const profiles = seen.filter(
    (entry): entry is typeof entry & { found: Extract<Inspection, { state: 'ok' }> } =>
      entry.found.state === 'ok',
  );
  let kept: number | null = profiles[0]?.slot ?? null;
  if (profiles.length > 1) {
    const selected = selectedSlotExactly();
    if (selected === 'unreadable')
      return { state: 'skipped', why: 'The selection cannot be read.' };
    if (!selected || !profiles.some((entry) => entry.slot === selected))
      return { state: 'skipped', why: 'No profile that loads is selected, so none can be kept.' };
    kept = selected;
  }
  const keep = profiles.find((entry) => entry.slot === kept);
  // Every slot, and the one that stays, is looked at again before the first removal: if any of them
  // is not what was read, nothing at all is deleted.
  const changed = (slot: number, was: Inspection): boolean => {
    const now = inspect(slot, chain);
    return was.state === 'ok' ? !matches(now, expectationOf(was)!) : now.state !== 'empty';
  };
  for (const { slot, found } of seen)
    if (slot !== kept && changed(slot, found))
      return { state: 'skipped', why: `Slot ${slot} changed meanwhile.` };
  if (keep && changed(keep.slot, keep.found))
    return { state: 'skipped', why: `Slot ${keep.slot} changed meanwhile.` };
  const removed: number[] = [];
  try {
    for (const { slot, found } of seen) {
      if (slot === kept || found.state !== 'ok') continue;
      // And once more right before each removal (another tab can act at any moment): only what was
      // read is removed, and the profile that stays is still the one that was kept. A change found
      // here stops it part way, as a refused removal does.
      if (changed(slot, found) || (keep && changed(keep.slot, keep.found)))
        return { state: 'failed', removed };
      localStorage.removeItem(slotKey(slot));
      removed.push(slot);
      // Its run save and drafts go with it, as when a profile is deleted.
      runSaves.remove(slot);
      removeEditorDrafts(slot);
    }
    localStorage.setItem(ONE_KEY, '1');
  } catch {
    return { state: 'failed', removed };
  }
  return { state: 'done', kept, removed };
}

/**
 * Press Play on the one profile (decision 170): the migration runs first (once), then the profile
 * is the one the game plays (`activeSlot`: the selected slot, else the first that loads, else the
 * first empty one for a new profile). It is selected and stamped like `playSlot` does, so a
 * stamp the browser will not write does not stop the player. When no slot can be used at all
 * (every one broken or unreadable) the game plays on an in-memory profile that never saves.
 *
 * While anything is unexpected (the migration was skipped, or a slot is broken or unreadable) Play
 * chooses nothing and creates nothing: it plays the profile that loads (the selected one, else the
 * first) as it is, without writing the selection or a stamp, and with none that loads it plays in
 * memory. Writing the selection, or a new profile, would decide for a later migration which
 * profile stays: a broken profile that loads again after a fix could then be the one deleted.
 */
export function startOneProfile(
  now: number = Date.now(),
  chain: Chain = REAL,
): { ok: true; choice: PlayChoice } | { ok: false; reason: string } {
  const migration = migrateToOneProfile(chain);
  const blocked = SLOTS.some((slot) => {
    const state = inspect(slot, chain).state;
    return state === 'broken' || state === 'unavailable';
  });
  if (migration.state === 'skipped' || blocked) {
    const active = activeSlot(chain);
    if (active?.found.state === 'ok')
      return {
        ok: true,
        choice: { slot: active.slot, saved: true, expect: expectationOf(active.found)! },
      };
    return { ok: true, choice: { slot: null, saved: false, expect: null } };
  }
  const active = activeSlot(chain);
  if (!active) return { ok: true, choice: { slot: null, saved: false, expect: null } };
  const started = playSlot(active.slot, expectationOf(active.found)!, now, chain);
  return started.ok ? started : { ok: false, reason: started.reason };
}

/**
 * The tanks of the one profile, read fresh and never written: what the guest import at account
 * creation offers (plan, "Library", decision 14). Nothing when no profile loads. Never throws.
 */
export function readProfileTanks(
  chain: Chain = REAL,
): { slot: number; name: string; profileId: string; tanks: readonly TankDesign[] }[] {
  const active = activeSlot(chain);
  if (!active || active.found.state !== 'ok') return [];
  const { profile } = active.found;
  return [{ slot: active.slot, name: profile.name, profileId: profile.id, tanks: profile.tanks }];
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
 * empty or unavailable slot, and for a slot that holds something else than the caller named
 * (`expected`): a download never gives the file of a replacement. The browser download itself is
 * not done here.
 */
export function exportSlot(
  slot: number,
  expected: SlotExpectation,
  chain: Chain = REAL,
): { filename: string; text: string } | null {
  if (!validSlot(slot)) return null;
  const found = inspect(slot, chain);
  if (!matches(found, expected)) return null;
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
  // All parsing and validation first; `writeIfEmpty` then looks at the slot again right before the
  // write, because the parse above can take long enough for another tab to fill the slot.
  const read = profileFromFile(text, chain.steps, chain.current);
  if (!read.ok) return read;
  // An imported profile is a different profile, whatever id the file carries: a fresh one.
  return writeIfEmpty(slot, { ...read.profile, id: newId() }, chain);
}
