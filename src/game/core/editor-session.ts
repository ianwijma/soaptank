// The frame's editor session: the unsaved work of the standalone editor, so that leaving the editor
// and coming back finds the build and its undo history. Pure data; the shell holds it.
//
// A draft belongs to the tank the editor was opened on (the menu's new tank, or a library tank).
// Saving a tank ends its draft: nothing is unsaved then. Editing in a run keeps no draft; the run's
// own tank is what is edited.

import { initialEditorSnapshots, type EditorSnapshots } from '../simulation/editor-history';
import type { TankDesign } from './types';

/** The build being worked on and its undo history. */
export interface EditorWork {
  design: TankDesign;
  history: EditorSnapshots;
}

export interface EditorDraft extends EditorWork {
  /** The name the save dialog starts with. */
  saveName: string;
  /** `openingKey` of the tank the editor was opened on. */
  opened: string;
}

/** The drafts by the id of the tank the editor was opened on. */
export type EditorDrafts = Readonly<Record<string, EditorDraft>>;

/**
 * What an editor opened on this tank starts from. A draft made from another build under the same id
 * is not this tank's draft.
 */
export function openingKey(tank: TankDesign): string {
  return JSON.stringify([
    tank.name,
    tank.avatar,
    tank.parts.map((p) => [p.key, p.type, p.x, p.y, p.rotation, p.scale, p.twin]),
  ]);
}

/** An editor opened on a tank with nothing kept: its history starts as it always did. */
export function newEditorDraft(tank: TankDesign, saveName: string): EditorDraft {
  return {
    design: structuredClone(tank),
    history: initialEditorSnapshots(tank.parts),
    saveName,
    opened: openingKey(tank),
  };
}

/** The draft kept for this tank, or a new one. */
export function openEditorDraft(
  drafts: EditorDrafts,
  tank: TankDesign,
  saveName: string,
): EditorDraft {
  const kept = Object.hasOwn(drafts, tank.id) ? drafts[tank.id] : undefined;
  return kept?.opened === openingKey(tank) ? kept : newEditorDraft(tank, saveName);
}

export function keepEditorDraft(
  drafts: EditorDrafts,
  id: string,
  draft: EditorDraft,
): EditorDrafts {
  return { ...drafts, [id]: draft };
}

export function dropEditorDraft(drafts: EditorDrafts, id: string): EditorDrafts {
  return Object.fromEntries(Object.entries(drafts).filter(([key]) => key !== id));
}
