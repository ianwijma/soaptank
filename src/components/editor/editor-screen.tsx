'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorWork } from '@/game/core/editor-session';
import { editorStatsBar } from '@/game/core/editor-stats-bar';
import type { TankDesign } from '@/game/core/types';
import {
  acceptedEditorParts,
  canRedoEditor,
  canUndoEditor,
  initialEditorSnapshots,
  redoEditorStep,
  undoEditorStep,
  type EditorSnapshots,
  type EditorTimeline,
} from '@/game/simulation/editor-history';
import { EditorLeftDock } from './editor-left-dock';
import { EditorStatsBar } from './editor-stats-bar';
import { EditorTopBar } from './editor-top-bar';
import './editor.css';

/**
 * The new tank editor's frame (plan, workstream E; shown only behind `/editor?layout=new` until it
 * replaces the old one): the top bar, three docks and the stats bar, laid out over the whole
 * window. The docks and the canvas are empty slots; the steps that fill them come after this one.
 * Back, Undo and Redo work and the stats follow the build, which the session keeps as it does for
 * the old editor.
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
  const [touched, setTouched] = useState(false);
  const [deviceFailed, setDeviceFailed] = useState(false);
  const stats = useMemo(
    () => editorStatsBar(design.parts, design.avatar, level),
    [design.parts, design.avatar, level],
  );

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
      <section className="editor-canvas-slot" aria-label="Tank">
        <p className="editor-empty">The tank is drawn here.</p>
      </section>
      <aside className="editor-dock editor-right-dock" aria-label="Selected part">
        <p className="editor-empty">Select a part to see it here.</p>
      </aside>
      <EditorStatsBar stats={stats} />
    </div>
  );
}
