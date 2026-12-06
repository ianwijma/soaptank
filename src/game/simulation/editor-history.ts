import type { TankPart } from '../core/types';

export type EditorSnapshots = readonly (readonly TankPart[])[];
const copy = (parts: readonly TankPart[]): TankPart[] => structuredClone([...parts]);

/** Setup records an empty snapshot; importing a tank appends the imported parts. */
export function initialEditorSnapshots(parts: readonly TankPart[]): EditorSnapshots {
  return parts.length ? [[], copy(parts)] : [[]];
}
/** The history has no cap and records accepted no-op operations too. */
export function appendEditorSnapshot(
  history: EditorSnapshots,
  parts: readonly TankPart[],
): EditorSnapshots {
  return [...history, copy(parts)];
}
export function acceptedEditorParts(history: EditorSnapshots): TankPart[] {
  return copy(history.at(-1) ?? []);
}
/** Undo restores the preceding accepted parts without rolling back enemy stat fields. */
export function undoEditorSnapshot(history: EditorSnapshots): EditorSnapshots {
  return history.length > 1 ? history.slice(0, -1) : history;
}

/**
 * The history with its redo list: what undo took away, so that redo can bring it back. The next
 * redo is the last of `redo`; the accepted parts are the last of `history` as before.
 */
export interface EditorTimeline {
  history: EditorSnapshots;
  redo: EditorSnapshots;
}
export const canUndoEditor = ({ history }: EditorTimeline): boolean => history.length > 1;
export const canRedoEditor = ({ redo }: EditorTimeline): boolean => redo.length > 0;
/** Undo that keeps what it took away for redo. With nothing to undo it changes nothing. */
export function undoEditorStep(timeline: EditorTimeline): EditorTimeline {
  if (!canUndoEditor(timeline)) return timeline;
  const { history, redo } = timeline;
  return { history: history.slice(0, -1), redo: [...redo, history[history.length - 1]] };
}
/** Redo puts back what the last undo took away. With nothing to redo it changes nothing. */
export function redoEditorStep(timeline: EditorTimeline): EditorTimeline {
  if (!canRedoEditor(timeline)) return timeline;
  const { history, redo } = timeline;
  return { history: [...history, redo[redo.length - 1]], redo: redo.slice(0, -1) };
}
/** A new edit (no-op ones too, like the history) records the parts and clears the redo list. */
export function recordEditorEdit(
  { history }: EditorTimeline,
  parts: readonly TankPart[],
): EditorTimeline {
  return { history: appendEditorSnapshot(history, parts), redo: [] };
}
