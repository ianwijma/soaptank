'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EditorWork } from '@/game/core/editor-session';
import { editorStatsBar } from '@/game/core/editor-stats-bar';
import type { TankDesign, Vec } from '@/game/core/types';
import { addPart } from '@/game/simulation/editor-add';
import type { PaletteContext } from '@/game/simulation/editor-palette';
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
import { modeAxes, modeOps, type MirrorMode } from '@/game/simulation/editor-mirror';
import { validPlacement } from '@/game/simulation/editor-placement';
import { EditorCanvas } from './editor-canvas';
import { EditorLeftDock } from './editor-left-dock';
import { EditorMirrorDock } from './editor-mirror-dock';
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
  const lines = useMemo(() => modeAxes(mirror), [mirror]);
  const [touched, setTouched] = useState(false);
  const [deviceFailed, setDeviceFailed] = useState(false);
  // The part armed for placing, and why the last placing was refused.
  const [chosen, setChosen] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const nextKey = useRef(0);
  const stats = useMemo(
    () => editorStatsBar(design.parts, design.avatar, level),
    [design.parts, design.avatar, level],
  );
  const paletteContext: PaletteContext = {
    avatar: design.avatar,
    level,
    classId: stats.tierNumber,
    budget: stats.gp.allowed,
    gp: stats.gp.used,
    bp: stats.bp.used,
  };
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

  /** Adds the armed part at a point of the tank, as one edit; a refused part says why. */
  function place(point: Vec, dropped?: number) {
    const type = dropped ?? chosen;
    if (type === null) return;
    // A new key that no part holds, nor any copy of it (`<key>-twin`, `<key>-twin-2`, ...).
    let key: string;
    do key = `part-${Date.now().toString(36)}-${nextKey.current++}`;
    while (design.parts.some((p) => p.key === key || p.key.startsWith(`${key}-twin`)));
    const added = addPart(design.parts, type, point, mirror, key, {
      avatar: design.avatar,
      level,
      maxTier: MAX_TIER,
    });
    if ('error' in added) {
      setMessage(added.error);
      return;
    }
    setMessage('');
    setTimeline(recordEditorEdit(timeline, added.parts));
    setDesign({ ...design, parts: added.parts });
    setTouched(true);
  }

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
      <EditorLeftDock
        placed={design.parts.length}
        available={{
          context: paletteContext,
          chosen,
          onChoose: (id) => {
            setChosen(id);
            setMessage('');
          },
          copies: modeOps(mirror).length + 1,
          message,
        }}
      />
      <EditorCanvas
        parts={design.parts}
        tier={stats.tierNumber}
        lines={lines}
        invalid={invalid}
        onPlace={chosen === null ? undefined : place}
      >
        <EditorMirrorDock mode={mirror} onChange={setMirror} />
      </EditorCanvas>
      <aside className="editor-dock editor-right-dock" aria-label="Selected part">
        <p className="editor-empty">Select a part to see it here.</p>
      </aside>
      <EditorStatsBar stats={stats} />
    </div>
  );
}
