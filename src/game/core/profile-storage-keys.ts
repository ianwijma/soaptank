/**
 * The `localStorage` names of the profile slots and the editor drafts, kept in core so the rules
 * (and the diagnostics file's list of known names) read the same constants the browser services
 * write with (`services/profile-slots.ts`, `services/editor-drafts.ts`). Names only, no storage.
 */
export const SLOT_COUNT = 6;
export const BASE_KEY = 'soaptank.profile.v1';
export const SELECTED_KEY = `${BASE_KEY}.selected`;
/** Written once the move to one profile has run: it never runs again (`migrateToOneProfile`). */
export const ONE_KEY = `${BASE_KEY}.one`;
/** Slot 1 keeps the original key; the others append their number. */
export const slotKey = (slot: number) => (slot === 1 ? BASE_KEY : `${BASE_KEY}.${slot}`);
/** The drafts of the profile in a slot: every slot has its own, slot 1 included. */
export const editorDraftsKey = (slot: number) => `soaptank.editor-drafts.v1.${slot}`;

const SLOTS = Array.from({ length: SLOT_COUNT }, (_, i) => i + 1);
/** Every profile name that can exist: the slots, the selection and the one-profile marker. */
export const PROFILE_STORAGE_KEYS: readonly string[] = [
  ...SLOTS.map(slotKey),
  SELECTED_KEY,
  ONE_KEY,
];
/** Every editor drafts name that can exist. */
export const EDITOR_DRAFTS_STORAGE_KEYS: readonly string[] = SLOTS.map(editorDraftsKey);
