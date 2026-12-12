// The frame's editor session: the unsaved work of the standalone editor, so that leaving the editor
// and coming back finds the build and its undo history. Pure data; the shell holds it.
//
// A draft belongs to the tank the editor was opened on (the menu's new tank, or a library tank).
// Saving a tank ends its draft: nothing is unsaved then. Editing in a run keeps no draft; the run's
// own tank is what is edited.

import { PART_BY_ID, STARTER } from '../data/catalog';
import { initialEditorSnapshots } from '../simulation/editor-history';
import type { EditorSnapshots } from '../simulation/editor-history';
import { validateDesign } from './profile-validation';
import { remixDraftKey, stripBadRemixMark } from './remix-mark';
import type { TankDesign, TankPart } from './types';

/**
 * The build being worked on, its undo history and what undo took away (`redo`, the next redo
 * last). A new edit clears `redo` (`recordEditorEdit`); an editor without redo hands on none.
 */
export interface EditorWork {
  design: TankDesign;
  history: EditorSnapshots;
  redo: EditorSnapshots;
}

export interface EditorDraft extends EditorWork {
  /** The tank the editor was opened on. */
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
  // A remix of a built-in has one draft per built-in; reopening resumes it, Save ends it.
  const remix = remixDraftKey(tank);
  if (remix !== null) return remix;
  return JSON.stringify([
    tank.id,
    tank.name,
    tank.author,
    tank.avatar,
    tank.parts.map((p) => [p.key, p.type, p.x, p.y, p.rotation, p.scale, p.twin]),
  ]);
}

/** An editor opened on a tank with nothing kept: its history starts as it always did. */
export function newEditorDraft(tank: TankDesign, saveName: string): EditorDraft {
  return {
    design: structuredClone(tank),
    history: initialEditorSnapshots(tank.parts),
    redo: [],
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
// of each draft (undo then reaches back that far after a reload; the build itself is whole) and
// as many redo snapshots, the ones nearest to the build.

/**
 * The version of the stored text. Version 1 had no redo list: its drafts are read with an empty
 * one. Text of any other version is not read.
 */
export const EDITOR_DRAFTS_VERSION = 2;
/** How many of the newest history snapshots of a draft are stored, and as many redo ones. */
export const PERSISTED_HISTORY = 50;
/** The most snapshots a stored draft may hold (history or redo), whatever wrote it. */
const HISTORY_READ_MAX = 1000;
/** The most parts a stored build or snapshot may hold. */
const PARTS_READ_MAX = 400;

/** `keep` of 1 stores the builds alone: no older history and no redo. */
export function encodeEditorDrafts(
  profileId: string,
  drafts: EditorDrafts,
  keep: number = PERSISTED_HISTORY,
): string {
  const kept = Object.fromEntries(
    Object.entries(drafts).map(([key, draft]) => [
      key,
      {
        ...draft,
        history: draft.history.slice(-Math.max(1, keep)),
        redo: keep > 1 ? draft.redo.slice(-keep) : [],
      },
    ]),
  );
  return JSON.stringify({ version: EDITOR_DRAFTS_VERSION, profileId, drafts: kept });
}

/**
 * Parts the editor can hold, none included. The library's position and size limits are not applied:
 * the editor accepts what a held nudge reaches, and a stored build must not be refused for it. A
 * part key is one part: two parts of a key would be drawn as one.
 */
function editableParts(parts: unknown): parts is TankPart[] {
  if (!Array.isArray(parts) || parts.length > PARTS_READ_MAX) return false;
  const keys = new Set<string>();
  return parts.every((p: TankPart) => {
    if (!p || typeof p.key !== 'string' || keys.has(p.key)) return false;
    keys.add(p.key);
    return (
      PART_BY_ID.has(p.type) &&
      typeof p.twin === 'string' &&
      [p.x, p.y, p.rotation, p.scale, p.radius].every(Number.isFinite) &&
      p.scale > 0 &&
      p.radius > 0 &&
      (p.hit === undefined || (Number.isFinite(p.hit) && p.hit >= 1 && p.hit <= 5))
    );
  });
}

/** A design the editor can hold: a valid design in every field but its parts, which may be none. */
function editableDesign(value: unknown): value is TankDesign {
  if (!value || typeof value !== 'object') return false;
  const { parts } = value as TankDesign;
  return editableParts(parts) && validateDesign({ ...value, parts: STARTER.parts });
}

function readableDraft(value: unknown): value is EditorDraft {
  if (!value || typeof value !== 'object') return false;
  const { design, history, redo, base, saveName } = value as EditorDraft;
  return (
    editableDesign(design) &&
    editableDesign(base) &&
    typeof saveName === 'string' &&
    saveName.length <= 100 &&
    Array.isArray(history) &&
    history.length >= 1 &&
    history.length <= HISTORY_READ_MAX &&
    history.every(editableParts) &&
    Array.isArray(redo) &&
    redo.length <= HISTORY_READ_MAX &&
    redo.every(editableParts)
  );
}

/** A stored draft of this version; version 1 had no redo list, so its drafts get an empty one. */
function withRedo(draft: unknown, version: unknown): unknown {
  return version === 1 && draft && typeof draft === 'object' ? { ...draft, redo: [] } : draft;
}

/** A stored draft whose designs lost a remix mark that is not valid (the draft stays). */
function withoutBadMarks(draft: unknown): unknown {
  if (!draft || typeof draft !== 'object') return draft;
  const { design, base } = draft as { design?: unknown; base?: unknown };
  return { ...draft, design: stripBadRemixMark(design), base: stripBadRemixMark(base) };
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
    if (stored.version !== 1 && stored.version !== EDITOR_DRAFTS_VERSION) return {};
    if (stored.profileId !== profileId) return {};
    if (!stored.drafts || typeof stored.drafts !== 'object') return {};
    return Object.fromEntries(
      Object.entries(stored.drafts)
        .map(([key, draft]) => [key, withoutBadMarks(withRedo(draft, stored.version))] as const)
        .filter(([, draft]) => readableDraft(draft)),
    ) as EditorDrafts;
  } catch {
    return {};
  }
}
