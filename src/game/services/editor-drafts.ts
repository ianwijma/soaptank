/**
 * The editor's drafts on the device (plan, workstream E: "drafts save automatically"). One text per
 * profile slot in `localStorage`, `soaptank.editor-drafts.v1.<slot>`, made by `encodeEditorDrafts`.
 * The text names the profile it belongs to, so a slot that now holds another profile reads nothing.
 *
 * Nothing here throws: a read that fails gives no drafts, a write that fails returns false and the
 * drafts stay in the session. A text too big for the device is stored again with the least history.
 */
import {
  decodeEditorDrafts,
  dropEditorDraft,
  encodeEditorDrafts,
  type EditorDraft,
  type EditorDrafts,
} from '../core/editor-session';
import { editorDraftsKey } from '../core/profile-storage-keys';

export const key = editorDraftsKey;

export function readEditorDrafts(slot: number, profileId: string): EditorDrafts {
  try {
    return decodeEditorDrafts(localStorage.getItem(key(slot)), profileId);
  } catch {
    return {};
  }
}

/**
 * Keeps one draft (`draft`) or forgets it (`null`) among the stored ones. The stored text is read
 * again for every change, so that another tab's drafts of the same profile stay. The caller has
 * checked that the slot still holds this profile (the text of another profile is replaced).
 */
export function changeStoredDraft(
  slot: number,
  profileId: string,
  draftKey: string,
  draft: EditorDraft | null,
): boolean {
  try {
    const others = dropEditorDraft(readEditorDrafts(slot, profileId), draftKey);
    return writeEditorDrafts(slot, profileId, draft ? { ...others, [draftKey]: draft } : others);
  } catch {
    return false;
  }
}

/** Stores the drafts of the profile in the slot; no drafts removes the text. */
function writeEditorDrafts(slot: number, profileId: string, drafts: EditorDrafts): boolean {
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
