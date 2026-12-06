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
  /** The tank last put into the editor, opened or loaded: the avatar picker's back returns to it. */
  base: TankDesign;
  /** The name the save dialog starts with. */
  saveName: string;
}

/** The drafts by `editorDraftKey` of the tank the editor was opened on. */
export type EditorDrafts = Readonly<Record<string, EditorDraft>>;

/**
 * Which draft is a tank's. The id alone does not tell tanks apart (two imported files can bring the
 * same one), and a draft made from another build is not this tank's, so the build is part of it.
 */
export function editorDraftKey(tank: TankDesign): string {
  return JSON.stringify([
    tank.id,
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
    base: structuredClone(tank),
    saveName,
  };
}

/** The draft kept for this tank, or a new one. */
export function openEditorDraft(
  drafts: EditorDrafts,
  tank: TankDesign,
  saveName: string,
): EditorDraft {
  return drafts[editorDraftKey(tank)] ?? newEditorDraft(tank, saveName);
}

export function keepEditorDraft(
  drafts: EditorDrafts,
  key: string,
  draft: EditorDraft,
): EditorDrafts {
  return { ...drafts, [key]: draft };
}

export function dropEditorDraft(drafts: EditorDrafts, key: string): EditorDrafts {
  return Object.fromEntries(Object.entries(drafts).filter(([other]) => other !== key));
}
