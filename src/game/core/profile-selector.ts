/**
 * What the profile selector shows and allows, worked out from the six slots (plan, section 2,
 * "Decided on 2026-12-03, for step 6"). Pure: the slots come in as data, the texts and the enabled
 * actions go out as data. Reading and writing the slots stays in `services/profile-slots.ts`.
 */

/** A slot as the storage service lists it (`SlotInfo` has the same shape). */
export type SlotState =
  | { slot: number; state: 'empty' | 'unavailable' }
  | {
      slot: number;
      state: 'ok';
      summary: {
        name: string;
        lastPlayed: number | null;
        highestLevel: number;
        savedTanks: number;
      };
    }
  | { slot: number; state: 'broken'; reason: 'unreadable' | 'newer' | 'failed' };

/** A slot can be played when it loads or is empty (Play then creates a new profile there). */
export const isSelectable = (info: SlotState) => info.state === 'ok' || info.state === 'empty';

/**
 * The slot that starts selected. `lastUsed` is the slot the player used last, whether or not it
 * still loads, or null when nothing was ever selected or the selection was deleted.
 * - The last-used slot, if it loads.
 * - Nothing used yet: the first slot that loads, else the first empty one.
 * - The last-used slot is broken or unavailable: nothing. It is marked and the player chooses
 *   another slot; a different profile is never picked for them (decided 2026-12-03).
 */
export function preselectedSlot(
  slots: readonly SlotState[],
  lastUsed: number | null,
): number | null {
  const used = slots.find((info) => info.slot === lastUsed);
  if (used?.state === 'ok') return used.slot;
  if (used && !isSelectable(used)) return null;
  const firstOk = slots.find((info) => info.state === 'ok');
  return (firstOk ?? slots.find((info) => info.state === 'empty'))?.slot ?? null;
}

/** The slot to show as selected after the list was read again: the current one if it can still be played. */
export function keepSelection(
  slots: readonly SlotState[],
  selected: number | null,
  lastUsed: number | null,
): number | null {
  const current = slots.find((info) => info.slot === selected);
  return current && isSelectable(current) ? current.slot : preselectedSlot(slots, lastUsed);
}

/** When no slot can be read at all (storage is blocked) the game still starts, without saving. */
export const canPlayWithoutSaving = (slots: readonly SlotState[]) =>
  slots.length > 0 && slots.every((info) => info.state === 'unavailable');

export const hasEmptySlot = (slots: readonly SlotState[]) =>
  slots.some((info) => info.state === 'empty');

export const NO_EMPTY_SLOT = 'Every slot is in use. Delete a profile to make room.';

export interface ActionState {
  enabled: boolean;
  /** Why it is not available, shown beside the control and read out with it. */
  reason?: string;
}
/** The actions a row offers; `null` means the row does not offer it at all. */
export interface RowActions {
  download: ActionState | null;
  upload: ActionState | null;
  rename: ActionState | null;
  duplicate: ActionState | null;
  delete: ActionState | null;
}
export interface RowView {
  slot: number;
  /** The profile's name, or "Slot n" when it has none to show. */
  title: string;
  /**
   * Names the row: its radio, its group of actions and the dialogs about it. It always holds the
   * slot number, so two profiles with the same name stay apart ("Slot 2, Ian", "Slot 3",
   * "Broken profile in slot 2"). The buttons inside the group are named by their verb alone: a name
   * such as "Delete profile Player" would also match `getByRole('button', { name: 'Play' })`,
   * which every browser test uses to start.
   */
  label: string;
  /** One line under the title. */
  detail: string;
  /** A short mark for a profile that cannot be played; shown as text, never as colour alone. */
  mark: string | null;
  selectable: boolean;
  actions: RowActions;
}

const BROKEN_REASON = {
  unreadable: 'This profile is unreadable.',
  newer: 'Made by a newer version of the game.',
  failed: 'It could not be upgraded.',
} as const;
export const UNAVAILABLE_TEXT = 'The browser would not let this profile be read';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A plain date such as "3 Dec 2026", or "never" for no time. Not tied to a locale: the caller gives
 * the offset of the player's time zone from UTC in minutes (`-new Date().getTimezoneOffset()`).
 */
export function formatPlayed(timestamp: number | null, offsetMinutes = 0): string {
  if (timestamp === null || !Number.isFinite(timestamp)) return 'never';
  const date = new Date(timestamp + offsetMinutes * 60_000);
  if (Number.isNaN(date.getTime())) return 'never';
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function summaryText(
  summary: { lastPlayed: number | null; highestLevel: number; savedTanks: number },
  offsetMinutes = 0,
): string {
  const played = formatPlayed(summary.lastPlayed, offsetMinutes);
  return [
    `Level ${summary.highestLevel}`,
    plural(summary.savedTanks, 'saved tank'),
    played === 'never' ? 'Never played' : `Played ${played}`,
  ].join(' · ');
}

/** The rows, in slot order. `offsetMinutes` is the player's time zone (see `formatPlayed`). */
export function rowViews(slots: readonly SlotState[], offsetMinutes = 0): RowView[] {
  const room = hasEmptySlot(slots);
  return slots.map((info): RowView => {
    const none: RowActions = {
      download: null,
      upload: null,
      rename: null,
      duplicate: null,
      delete: null,
    };
    const on: ActionState = { enabled: true };
    const slotTitle = `Slot ${info.slot}`;
    if (info.state === 'ok')
      return {
        slot: info.slot,
        title: info.summary.name,
        label: `Slot ${info.slot}, ${info.summary.name}`,
        detail: summaryText(info.summary, offsetMinutes),
        mark: null,
        selectable: true,
        actions: {
          ...none,
          download: on,
          rename: on,
          duplicate: room ? on : { enabled: false, reason: NO_EMPTY_SLOT },
          delete: on,
        },
      };
    if (info.state === 'broken')
      return {
        slot: info.slot,
        title: slotTitle,
        label: `Broken profile in slot ${info.slot}`,
        detail: BROKEN_REASON[info.reason],
        mark: 'BROKEN',
        selectable: false,
        actions: { ...none, download: on, delete: on },
      };
    if (info.state === 'unavailable')
      return {
        slot: info.slot,
        title: slotTitle,
        label: `Unreadable slot ${info.slot}`,
        detail: UNAVAILABLE_TEXT,
        mark: 'UNAVAILABLE',
        selectable: false,
        actions: none,
      };
    return {
      slot: info.slot,
      title: slotTitle,
      label: `Slot ${info.slot}`,
      detail: 'Empty',
      mark: null,
      selectable: true,
      actions: { ...none, upload: on },
    };
  });
}

/** The notice under the list when no slot is free for an upload or a copy, else null. */
export function fullNotice(slots: readonly SlotState[]): string | null {
  return slots.length > 0 && !hasEmptySlot(slots) ? NO_EMPTY_SLOT : null;
}
