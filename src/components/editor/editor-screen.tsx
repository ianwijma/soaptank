'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorWork } from '@/game/core/editor-session';
import { editorStatsBar } from '@/game/core/editor-stats-bar';
import type { TankDesign, TankPart } from '@/game/core/types';
import {
  acceptedEditorParts,
  canRedoEditor,
  canUndoEditor,
  initialEditorSnapshots,
  recordEditorEdit,
  redoEditorStep,
  undoEditorStep,
  type EditorSnapshots,
  type EditorTimeline,
} from '@/game/simulation/editor-history';
import { modeAxes, setGroupMode, type MirrorMode } from '@/game/simulation/editor-mirror';
import { validPlacement } from '@/game/simulation/editor-placement';
import { type PartSelection, emptySelection } from '@/game/simulation/editor-selection';
import {
  liveSelection,
  selectionLeaders,
  selectionMirrorMode,
  selectionSummary,
  wholeGroups,
} from '@/game/simulation/editor-selection-summary';
import { moveSelectionTo, setRotation, setScale } from '@/game/simulation/editor-transform';
import { EditorCanvas } from './editor-canvas';
import { EditorLeftDock } from './editor-left-dock';
import { EditorMirrorDock } from './editor-mirror-dock';
import { EditorRightDock } from './editor-right-dock';
import { EditorStatsBar } from './editor-stats-bar';
import { EditorTopBar } from './editor-top-bar';
import './editor.css';

/** The highest tier a tank may have in the standalone editor. */
const MAX_TIER = 6;
/** The mirror mode new parts are placed with until the player picks one: today's top-bottom. */
const FIRST_MIRROR_MODE: MirrorMode = 'top-bottom';

/**
 * The new tank editor's frame (plan, workstream E; shown only behind `/editor?layout=new` until it
 * replaces the old one): the top bar, three docks and the stats bar, laid out over the whole
 * window. The canvas shows the tank with zoom, pan and a mini-map; the docks are empty slots that
 * the steps after this one fill. Back, Undo and Redo work and the stats follow the build, which the
 * session keeps as it does for the old editor.
 */
export function EditorScreen({
  initial,
  initialHistory,
  initialRedo,
  resumed,
  backLabel,
  level,
  onWork,
  onExit,
  exitGuard,
}: {
  initial: TankDesign;
  /** The undo history of work taken up again; absent for a tank just opened. */
  initialHistory?: EditorSnapshots;
  /** What undo took away from that work. */
  initialRedo?: EditorSnapshots;
  /** The session already held a draft of this tank. */
  resumed: boolean;
  /** Where Back goes (the screen the editor was opened from). */
  backLabel: string;
  /** The level that sets the gun points allowed. */
  level: number;
  /**
   * The build and its history, each time an edit has changed them. It answers whether the device
   * holds the draft (false: only the session does, a reload would lose it).
   */
  onWork?: (work: EditorWork) => boolean | void;
  onExit: () => void;
  /** Holds the exit request for the browser's Back; the editor has no dialog to ask first. */
  exitGuard?: { current: (() => boolean) | null };
}) {
  const [design, setDesign] = useState<TankDesign>(() => structuredClone(initial));
  const [timeline, setTimeline] = useState<EditorTimeline>(() => ({
    history: initialHistory ?? initialEditorSnapshots(initial.parts),
    redo: initialRedo ?? [],
  }));
  // The mode new parts are placed with (the dock acts on the selection too, once parts can be
  // selected); the mirror lines on the canvas follow it.
  const [mirror, setMirror] = useState<MirrorMode>(FIRST_MIRROR_MODE);
  const [picked, setPicked] = useState<PartSelection>(emptySelection);
  // Parts that an undo, a load or a drag merge took away are no longer selected.
  const selection = useMemo(() => liveSelection(design.parts, picked), [design.parts, picked]);
  const selectedMode = useMemo(
    () => selectionMirrorMode(design.parts, selection),
    [design.parts, selection],
  );
  // The dock and the lines show the selection's mode, or the one for new parts with none selected.
  const shownMode = selectedMode ?? mirror;
  const lines = useMemo(
    () => modeAxes(shownMode === 'mixed' ? 'four-way' : shownMode),
    [shownMode],
  );
  const [touched, setTouched] = useState(false);
  const [deviceFailed, setDeviceFailed] = useState(false);
  const stats = useMemo(
    () => editorStatsBar(design.parts, design.avatar, level),
    [design.parts, design.avatar, level],
  );
  // A part past the edge stays where it is and is outlined; saving is refused for it later.
  const invalid = useMemo(
    () =>
      new Set(
        design.parts
          .filter((part) => !validPlacement(part, stats.tierNumber, MAX_TIER))
          .map((part) => part.key),
      ),
    [design.parts, stats.tierNumber],
  );

  const summary = useMemo(
    () => selectionSummary(design.parts, selection, invalid),
    [design.parts, selection, invalid],
  );

  // The newest parts, and whether a drag or a slider has changed them without an undo step yet.
  const partsRef = useRef(design.parts);
  partsRef.current = design.parts;
  const unrecorded = useRef(false);
  /** New parts: one undo step (`record`) or, while a drag or slider goes on, not yet. */
  function setParts(next: TankPart[], record = true) {
    if (next === partsRef.current) return;
    partsRef.current = next;
    setDesign((was) => ({ ...was, parts: next }));
    setTouched(true);
    if (record) {
      unrecorded.current = false;
      setTimeline((was) => recordEditorEdit(was, next));
    } else unrecorded.current = true;
  }
  /** A drag or a slider ended: what it changed is one undo step. */
  function commit() {
    if (!unrecorded.current) return;
    unrecorded.current = false;
    setTimeline((was) => recordEditorEdit(was, partsRef.current));
  }
  const leaders = () => selectionLeaders(partsRef.current, selection);
  /** The mirror dock: with parts selected it changes them (decision 47), else new parts. */
  function chooseMirror(mode: MirrorMode) {
    if (!selection.keys.length) {
      setMirror(mode);
      return;
    }
    const keys = leaders(),
      next = setGroupMode(partsRef.current, keys, mode);
    setParts(next);
    setPicked(wholeGroups(next, keys));
  }

  // Hands the work to the session when it changes, but not as the editor opens.
  const handedOn = useRef({ design, timeline });
  useEffect(() => {
    if (handedOn.current.design === design && handedOn.current.timeline === timeline) return;
    handedOn.current = { design, timeline };
    const stored = onWork?.({ design, history: timeline.history, redo: timeline.redo });
    setDeviceFailed(stored === false);
  }, [design, timeline, onWork]);

  // The browser's Back leaves like the Back button: a draft is kept, so nothing is asked.
  useEffect(() => {
    if (!exitGuard) return;
    exitGuard.current = () => {
      onExit();
      return true;
    };
    return () => {
      exitGuard.current = null;
    };
  });

  /** Undo and redo put the parts of the accepted snapshot back, as the old editor's undo does. */
  function move(next: EditorTimeline) {
    if (next === timeline) return;
    setTimeline(next);
    setDesign({ ...design, parts: acceptedEditorParts(next.history) });
    setTouched(true);
  }

  return (
    <div className="editor-screen">
      <EditorTopBar
        name={design.name}
        backLabel={backLabel}
        draft={deviceFailed ? 'unsaved' : resumed || touched ? 'saved' : 'none'}
        canUndo={canUndoEditor(timeline)}
        canRedo={canRedoEditor(timeline)}
        onBack={onExit}
        onUndo={() => move(undoEditorStep(timeline))}
        onRedo={() => move(redoEditorStep(timeline))}
      />
      <EditorLeftDock placed={design.parts.length} />
      <EditorCanvas
        parts={design.parts}
        tier={stats.tierNumber}
        lines={lines}
        invalid={invalid}
        selection={selection}
        onSelect={setPicked}
        onParts={(next) => setParts(next, false)}
        onCommit={commit}
      >
        <EditorMirrorDock mode={shownMode} onChange={chooseMirror} />
      </EditorCanvas>
      <EditorRightDock
        summary={summary}
        onMove={(axis, counts) =>
          setParts(moveSelectionTo(partsRef.current, selection, { [axis]: counts }))
        }
        onRotation={(degrees, record) =>
          setParts(setRotation(partsRef.current, selection, degrees), record)
        }
        onScale={(percent, record) =>
          setParts(setScale(partsRef.current, selection, percent), record)
        }
        onCommit={commit}
      />
      <EditorStatsBar stats={stats} />
    </div>
  );
}
