/**
 * The editor's drafts on the device (plan, workstream E: "drafts save automatically"). One text per
 * profile slot in `localStorage`, `soaptank.editor-drafts.v1.<slot>`, made by `encodeEditorDrafts`.
 * The text names the profile it belongs to, so a slot that now holds another profile reads nothing.
 *
 * Nothing here throws: a read that fails gives no drafts, a write that fails returns false and the
 * drafts stay in the session. A text too big for the device is stored again with the least history.
 */
import { decodeEditorDrafts, encodeEditorDrafts, type EditorDrafts } from '../core/editor-session';

const key = (slot: number) => `soaptank.editor-drafts.v1.${slot}`;

export function readEditorDrafts(slot: number, profileId: string): EditorDrafts {
  try {
    return decodeEditorDrafts(localStorage.getItem(key(slot)), profileId);
  } catch {
    return {};
  }
}

/** Stores the drafts of the profile in the slot; no drafts removes the text. */
export function writeEditorDrafts(slot: number, profileId: string, drafts: EditorDrafts): boolean {
  if (!Object.keys(drafts).length) return removeEditorDrafts(slot);
  // The newest history first; a device that cannot hold that gets the builds alone.
  for (const keep of [undefined, 1]) {
    try {
      localStorage.setItem(key(slot), encodeEditorDrafts(profileId, drafts, keep));
      return true;
    } catch {
      // Too big or no storage: the next try is smaller.
    }
  }
  return false;
}

export function removeEditorDrafts(slot: number): boolean {
  try {
    localStorage.removeItem(key(slot));
    return true;
  } catch {
    return false;
  }
}
