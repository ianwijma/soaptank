// The frame's editor session: the unsaved work of the standalone editor, so that leaving the editor
// and coming back finds the build and its undo history. Pure data; the shell holds it.
//
// A draft belongs to the tank the editor was opened on (the menu's new tank, or a library tank).
// Saving a tank ends its draft: nothing is unsaved then. Editing in a run keeps no draft; the run's
// own tank is what is edited.

import { STARTER } from '../data/catalog';
import { acceptedEditorParts, initialEditorSnapshots } from '../simulation/editor-history';
import type { EditorSnapshots } from '../simulation/editor-history';
import { validateDesign } from './profile-validation';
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

// --- Drafts on the device ---------------------------------------------------------------------
// The drafts of one profile as text, so that the work survives a reload. The history has no cap in
// the session, but a device's storage has: the text keeps the newest `PERSISTED_HISTORY` snapshots
// of each draft (undo then reaches back that far after a reload; the build itself is whole).

/** The version of the stored text; text of another version is not read. */
export const EDITOR_DRAFTS_VERSION = 1;
/** How many of the newest history snapshots of a draft are stored. */
export const PERSISTED_HISTORY = 50;
/** The most snapshots a stored draft may hold, whatever wrote it. */
const HISTORY_READ_MAX = 1000;

export function encodeEditorDrafts(
  profileId: string,
  drafts: EditorDrafts,
  keep: number = PERSISTED_HISTORY,
): string {
  const kept = Object.fromEntries(
    Object.entries(drafts).map(([key, draft]) => [
      key,
      { ...draft, history: draft.history.slice(-Math.max(1, keep)) },
    ]),
  );
  return JSON.stringify({ version: EDITOR_DRAFTS_VERSION, profileId, drafts: kept });
}

/** A design the editor can hold: any valid design, and also one with no parts yet. */
function editableDesign(value: unknown): value is TankDesign {
  if (!value || typeof value !== 'object') return false;
  const { parts } = value as TankDesign;
  return (
    Array.isArray(parts) &&
    validateDesign(parts.length ? value : { ...value, parts: STARTER.parts })
  );
}

function sameParts(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function readableDraft(value: unknown): value is EditorDraft {
  if (!value || typeof value !== 'object') return false;
  const { design, history, base, saveName } = value as EditorDraft;
  return (
    editableDesign(design) &&
    editableDesign(base) &&
    typeof saveName === 'string' &&
    saveName.length <= 100 &&
    Array.isArray(history) &&
    history.length >= 1 &&
    history.length <= HISTORY_READ_MAX &&
    history.every((snapshot) =>
      editableDesign({ ...STARTER, parts: Array.isArray(snapshot) ? snapshot : null }),
    ) &&
    // What the editor shows is what its history last accepted.
    sameParts(acceptedEditorParts(history), design.parts)
  );
}

/**
 * The drafts a stored text holds for this profile. Text that is missing, damaged, of another
 * version or another profile gives none; a draft that is not valid is left out, the others stay.
 */
export function decodeEditorDrafts(text: string | null, profileId: string): EditorDrafts {
  if (!text) return {};
  try {
    const record: unknown = JSON.parse(text);
    if (!record || typeof record !== 'object') return {};
    const stored = record as { version?: unknown; profileId?: unknown; drafts?: unknown };
    if (stored.version !== EDITOR_DRAFTS_VERSION || stored.profileId !== profileId) return {};
    if (!stored.drafts || typeof stored.drafts !== 'object') return {};
    return Object.fromEntries(
      Object.entries(stored.drafts).filter(([, draft]) => readableDraft(draft)),
    ) as EditorDrafts;
  } catch {
    return {};
  }
}
