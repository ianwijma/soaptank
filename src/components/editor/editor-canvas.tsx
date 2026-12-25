'use client';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { PART_DRAG_TYPE } from '@/game/core/editor-available';
import { CLASS_RINGS } from '@/game/core/constants';
import { pinchStep, wheelZoomFactor, type Touches } from '@/game/render/editor-canvas-input';
import { Panel, Pill } from '../kit/kit';
import { usePixelRatio } from './use-pixel-ratio';
import {
  DEFAULT_VIEW,
  ZOOM_MAX,
  ZOOM_MIN,
  fitTank,
  panBy,
  screenToTank,
  zoomByFactor,
  zoomPercent,
  zoomStep,
  type EditorView,
  type Viewport,
} from '@/game/core/editor-view';
import type { TankPart, Vec } from '@/game/core/types';
import { partAtPoint, partHitsPoint } from '@/game/render/editor-canvas-hit';
import {
  artworkReach,
  drawBackdrop,
  drawHitRings,
  drawInvalidOutlines,
  drawMarquee,
  drawSelection,
  hitRingRadius,
  type MirrorLine,
} from '@/game/render/editor-canvas-view';
import { TankPose, type TankBubble, type TankShape } from '@/game/render/tank-shapes';
import { photorealPicturesWantedNow } from '@/game/services/photoreal-store';
import { dragPress, pressAt, releasePress, type Press } from '@/game/simulation/editor-gesture';
import { type PartSelection, emptySelection } from '@/game/simulation/editor-selection';
import { CARD_FRAME_MS, CARD_MAX_STALL_MS, paintShapes } from '../tank-card-renderer';
import { DrawingBoundary } from '../drawing-boundary';
import { GuardedDraw } from '../guarded-draw';
import { EditorMinimap } from './editor-minimap';
import { EditorTankPicture } from './editor-tank-picture';

/** A picture that is not there after this long shows the loader, as the tank cards do. */
const LOADER_AFTER_MS = 150;

/** Pixels a press may move and still be a click. */
const TAP_SLOP = 5;
/** Pixels round a part's art that still count as on it, so a small part can be hit. */
const HIT_SLOP = 4;

/**
 * The editor's canvas: the tank drawn with the game's own shapes, the tier rings and the mirror
 * lines under it, parts that are not valid outlined in red, and the view (zoom and pan) of
 * `core/editor-view.ts`. The wheel and a pinch zoom, a drag from empty space pans, the pill's
 * buttons zoom and fit, and the mini-map shows where the view is and jumps to where it is clicked.
 * A press on a part selects its mirror group and a drag moves it (never the view); Ctrl, Shift or
 * Meta adds to the selection, and with one of them a drag from empty space is a marquee. What a
 * press does is decided in `simulation/editor-gesture.ts`.
 */
export function EditorCanvas({
  parts,
  tier,
  lines,
  invalid,
  selection,
  onSelect,
  onParts,
  onCommit,
  onCancel,
  onPlace,
  animate = false,
  kept,
  children,
}: {
  /** Where the view is kept above this canvas, so that a canvas that is made again has it. */
  kept?: { current: EditorView | null };
  /** The tank plays the game's animation (decision 156); off, it stands still. */
  animate?: boolean;
  /** The selected parts (whole mirror groups, the copies faded). */
  selection: PartSelection;
  onSelect: (selection: PartSelection) => void;
  /** The parts, as a drag moves them: every move, not yet an undo step. */
  onParts: (parts: TankPart[]) => void;
  /** A drag ended: what it moved is one undo step. */
  onCommit: () => void;
  /** A drag was cancelled: the parts are back as they were when it began, and nothing is recorded. */
  onCancel: (parts: TankPart[]) => void;
  /** What lies over the canvas, outside its drawing (the mirror dock). */
  children?: ReactNode;
  parts: readonly TankPart[];
  /** The tank's tier: its ring stands out and Fit includes it. */
  tier: number;
  /** The mirror lines of the mode in use. */
  lines: readonly MirrorLine[];
  /** The keys of the parts that are not valid where they stand. */
  invalid: ReadonlySet<string>;
  /**
   * Present while a part is armed for placing: a click that is not a pan, or a part card dropped on
   * the canvas (which names it), or Enter on the focused canvas, asks for a part at that point of
   * the tank.
   */
  onPlace?: (point: Vec, part?: number) => void;
}) {
  const holder = useRef<HTMLElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    [viewport, setViewport] = useState<Viewport | null>(null),
    [view, setViewState] = useState<EditorView>(() => kept?.current ?? { ...DEFAULT_VIEW }),
    dpr = usePixelRatio(),
    viewRef = useRef(view),
    viewportRef = useRef(viewport),
    // A kept view is not fitted over.
    fitted = useRef(!!kept?.current),
    pointers = useRef(new Map<number, Vec>()),
    live = useRef<{ parts: TankPart[]; selection: PartSelection }>({
      parts: [],
      selection: emptySelection(),
    }),
    // The press of the first pointer: what it began, where, and whether it went past the slop.
    pressRef = useRef<{
      id: number;
      press: Press;
      start: Vec;
      moved: boolean;
      /** The parts and the selection the press began with: where a cancelled drag goes back to. */
      startParts: TankPart[];
      startSelection: PartSelection;
      /** The parts the drag last gave the screen: others later mean they were changed meanwhile. */
      lastParts?: TankPart[];
    } | null>(null),
    [marquee, setMarquee] = useState<{ from: Vec; to: Vec } | null>(null);
  viewportRef.current = viewport;
  const setView = (next: EditorView) => {
    viewRef.current = next;
    if (kept) kept.current = next;
    setViewState(next);
  };

  // What the handlers read: the newest parts and selection, also between two renders of a drag.
  live.current = { parts: parts as TankPart[], selection };
  const selected = useMemo(() => new Set(selection.keys), [selection.keys]),
    ghosts = useMemo(() => new Set(selection.ghosts), [selection.ghosts]);
  // The game's own pose of the tank (`TankPose`): its first frame is the still tank that hit tests
  // and the reach read; with the animation on it is stepped at the card's 30 frames a second and
  // only the drawing follows. An edit makes a new pose, so the animation starts again.
  const pose = useMemo(() => new TankPose({ parts: [...parts] }), [parts]),
    shapes = useMemo(() => pose.shapes(), [pose]),
    bubbles = useMemo(() => pose.bubbles(), [pose]),
    reach = useMemo(() => artworkReach(shapes, parts), [shapes, parts]),
    ring = CLASS_RINGS[Math.max(0, Math.min(CLASS_RINGS.length, tier) - 1)];
  // The frame last drawn, and the pose it is of: another pose (an edit, the switch off and on) draws
  // the still tank until its own first frame.
  const [played, setPlayed] = useState<{
    pose: TankPose;
    shapes: TankShape[];
    bubbles: TankBubble[];
    time: number;
  } | null>(null);
  // The New look's photoreal tank on the sand; an old look keeps the drawn one.
  const [photoreal] = useState(photorealPicturesWantedNow),
    picture = useRef<EditorTankPicture | null>(null),
    [picturePending, setPicturePending] = useState(photoreal),
    [slowLoad, setSlowLoad] = useState(false),
    // The wheel turned a moment ago: the picture counts as moving, like under a finger.
    wheeled = useRef<ReturnType<typeof setTimeout> | null>(null),
    // Draws the whole canvas with the newest state.
    redraw = useRef<() => void>(() => {}),
    // Every draw goes through here: a canvas that cannot be drawn keeps its parts and is drawn
    // again later.
    [guard] = useState(
      () =>
        new GuardedDraw(
          'the editor canvas',
          () => redraw.current(),
          () => {
            if (canvas.current) canvas.current.dataset.picture = 'loading';
          },
        ),
    );
  useEffect(() => () => guard.stop(), [guard]);
  useEffect(() => {
    if (!animate) return;
    let last: number | null = null,
      owed = 0,
      request = 0;
    const tick = (now: number) => {
      request = requestAnimationFrame(tick);
      owed += Math.min(CARD_MAX_STALL_MS, last === null ? 0 : now - last);
      last = now;
      const frames = Math.floor(owed / CARD_FRAME_MS);
      if (!frames) return;
      owed -= frames * CARD_FRAME_MS;
      for (let i = 0; i < frames; i++) pose.step();
      setPlayed(
        photoreal
          ? { pose, shapes, bubbles: pose.bubbles(), time: now / 1000 }
          : { pose, shapes: pose.shapes(), bubbles, time: 0 },
      );
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [animate, pose]);
  const playing = animate && played?.pose === pose ? played : null,
    drawn = playing ? playing.shapes : shapes;
  const fit = (size: Viewport): EditorView => {
    const reachOf = new Map(parts.map((p) => [p, reach.get(p.key)] as const));
    return fitTank(parts, size, ring, (part) =>
      Math.max(
        reachOf.get(part as TankPart) ?? Math.abs(part.radius * part.scale),
        hitRingRadius(part as TankPart),
      ),
    );
  };

  // The canvas is as big as its holder.
  useEffect(() => {
    const node = holder.current;
    if (!node) return;
    const measure = () => {
      const { width, height } = node.getBoundingClientRect();
      setViewport((was) =>
        was && was.width === width && was.height === height ? was : { width, height },
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);

  // The first view shows the whole tank and its ring, at most at 100 %.
  useEffect(() => {
    if (!viewport || fitted.current || viewport.width < 1 || viewport.height < 1) return;
    fitted.current = true;
    const all = fit(viewport);
    setView({ ...all, zoom: Math.min(1, all.zoom) });
    // Only when the canvas first has a size.
  }, [viewport]);

  // Everything on the canvas, drawn again whenever what it shows changes.
  redraw.current = () => {
    const element = canvas.current;
    if (!element || !viewport || viewport.width < 1 || viewport.height < 1) return;
    const pixels = {
      width: Math.round(viewport.width * dpr),
      height: Math.round(viewport.height * dpr),
    };
    if (element.width !== pixels.width || element.height !== pixels.height) {
      element.width = pixels.width;
      element.height = pixels.height;
    }
    const ctx = element.getContext('2d');
    if (!ctx) throw new Error('no 2D context');
    drawBackdrop(ctx, view, viewport, dpr, { rings: CLASS_RINGS, tier, lines }, photoreal);
    if (picture.current) {
      const screen = element.closest('.editor-screen')!.getBoundingClientRect(),
        at = element.getBoundingClientRect(),
        made = picture.current.draw(ctx, {
          parts,
          bubbles: playing ? playing.bubbles : bubbles,
          view,
          viewport,
          dpr,
          moving: pointers.current.size > 0 || wheeled.current !== null || playing !== null,
          time: playing?.time ?? 0,
          sand: {
            width: screen.width,
            height: screen.height,
            offsetX: at.left - screen.left,
            offsetY: at.top - screen.top,
          },
        });
      element.dataset.picture = made.current ? 'ready' : 'loading';
      // The loader is for a canvas with no picture at all, while one may still come.
      setPicturePending(!made.drawn && !picture.current.spent());
    } else if (!photoreal)
      paintShapes(
        ctx,
        drawn,
        {
          x: (viewport.width / 2 - view.centerX * view.zoom) * dpr,
          y: (viewport.height / 2 - view.centerY * view.zoom) * dpr,
        },
        view.zoom * dpr,
      );
    drawHitRings(ctx, view, viewport, dpr, parts, photoreal);
    drawInvalidOutlines(
      ctx,
      view,
      viewport,
      dpr,
      parts.filter((p) => invalid.has(p.key)),
      reach,
      photoreal,
    );
    drawSelection(
      ctx,
      view,
      viewport,
      dpr,
      parts.filter((p) => selected.has(p.key)),
      ghosts,
      reach,
      photoreal,
    );
    if (marquee) drawMarquee(ctx, dpr, marquee.from, marquee.to, photoreal);
  };
  // The maker's picture of this editor, held while it is open. Declared before the drawing effect,
  // so that the first draw has it.
  useEffect(() => {
    if (!photoreal) return;
    const again = guard.run,
      made = new EditorTankPicture(again),
      stop = made.subscribe(again),
      screen = holder.current?.closest('.editor-screen'),
      // The canvas moves over the sand when the screen scrolls or what lies round it grows.
      watch = new ResizeObserver(again);
    picture.current = made;
    screen?.addEventListener('scroll', again);
    if (screen) watch.observe(screen);
    return () => {
      screen?.removeEventListener('scroll', again);
      watch.disconnect();
      stop();
      made.release();
      picture.current = null;
    };
  }, [photoreal]);
  useEffect(() => {
    guard.run();
  }, [view, viewport, reach, parts, tier, lines, invalid, selected, ghosts, marquee, dpr]);
  // A frame of the animation is no change: it does not cut a failure's pause short.
  useEffect(() => {
    if (playing) guard.frame();
    else guard.run();
  }, [playing]);
  // A canvas that goes in the middle of a drag keeps what the drag moved, as one undo step.
  const commitNow = useRef(onCommit);
  commitNow.current = onCommit;
  useEffect(
    () => () => {
      const pressed = pressRef.current;
      pressRef.current = null;
      if (pressed?.press.kind === 'part' && pressed.lastParts) commitNow.current();
    },
    [],
  );
  useEffect(
    () => () => {
      if (wheeled.current) clearTimeout(wheeled.current);
    },
    [],
  );
  useEffect(() => {
    setSlowLoad(false);
    if (!picturePending) return;
    const timer = setTimeout(() => setSlowLoad(true), LOADER_AFTER_MS);
    return () => clearTimeout(timer);
  }, [picturePending]);

  // The wheel zooms around the pointer. It is a native listener: a React one cannot stop the page
  // from scrolling.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      const size = viewportRef.current;
      if (!size) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      if (wheeled.current) clearTimeout(wheeled.current);
      wheeled.current = setTimeout(() => {
        wheeled.current = null;
        guard.run();
      }, 200);
      setView(
        zoomByFactor(
          viewRef.current,
          size,
          { x: event.clientX - rect.left, y: event.clientY - rect.top },
          wheelZoomFactor(event.deltaY, event.deltaMode),
        ),
      );
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  const local = (event: MouseEvent): Vec => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const toTank = (point: Vec) => screenToTank(viewRef.current, viewportRef.current!, point);
  /** The part drawn on top at a point of the canvas, if the art is there. */
  const partAt = (point: Vec) =>
    viewportRef.current
      ? partAtPoint(shapes, toTank(point), HIT_SLOP / viewRef.current.zoom)
      : undefined;
  /** Takes a new selection (a press, a drag that merged parts) and tells the screen. */
  function select(next: PartSelection) {
    if (next === live.current.selection) return;
    live.current.selection = next;
    onSelect(next);
  }
  /** A press is over: a drag that moved parts is one undo step. */
  function endPress(id: number, at: Vec | null) {
    const pressed = pressRef.current;
    if (pressed?.id !== id) return;
    pressRef.current = null;
    setMarquee(null);
    if (!at || !viewportRef.current) {
      if (pressed.press.kind === 'part' && (pressed.press.drag || pressed.press.base)) onCommit();
      return;
    }
    // A part is armed: a click that did not move places it, and nothing else is decided.
    if (onPlace) {
      if (!pressed.moved) onPlace(toTank(at));
      return;
    }
    const done = releasePress(
      pressed.press,
      live.current.parts,
      live.current.selection,
      toTank(at),
      pressed.moved,
      (part, x, y) => partHitsPoint(shapes, part.key, { x, y }),
    );
    select(done.selection);
    if (done.commit) onCommit();
  }
  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = local(event),
      alone = pointers.current.size === 0;
    pointers.current.set(event.pointerId, point);
    if (!alone) {
      // A second finger makes it a pinch: whatever the first one began ends as it is.
      const first = pressRef.current;
      if (first) endPress(first.id, null);
      return;
    }
    if (!viewportRef.current) return;
    // With a part armed for placing, a press is a pan, and a click that did not move places the
    // part; nothing is selected or dragged until the card is put down.
    if (onPlace) {
      pressRef.current = {
        id: event.pointerId,
        press: { kind: 'pan' },
        start: point,
        moved: false,
        startParts: live.current.parts,
        startSelection: live.current.selection,
      };
      return;
    }
    // A press on a part selects it and drags it; one on empty space pans (or, with Ctrl, Shift or
    // Meta held, draws a marquee).
    const result = pressAt(
      live.current.parts,
      live.current.selection,
      partAt(point),
      event.ctrlKey || event.shiftKey || event.metaKey,
      toTank(point),
    );
    select(result.selection);
    pressRef.current = {
      id: event.pointerId,
      press: result.press,
      start: point,
      moved: false,
      startParts: live.current.parts,
      startSelection: result.selection,
    };
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const known = pointers.current.get(event.pointerId),
      size = viewportRef.current;
    if (!size) return;
    const at = local(event);
    if (!known) {
      // Nothing pressed: the pointer shows what a press would take (a part armed for placing
      // keeps its crosshair).
      event.currentTarget.style.cursor = !onPlace && partAt(at) ? 'pointer' : '';
      return;
    }
    const fingers = (): Touches => {
      const [a, b] = pointers.current.values();
      return [a, b];
    };
    if (pointers.current.size === 1) {
      const pressed = pressRef.current;
      if (pressed?.id === event.pointerId) {
        if (!pressed.moved && Math.hypot(at.x - pressed.start.x, at.y - pressed.start.y) > TAP_SLOP)
          pressed.moved = true;
        if (pressed.press.kind === 'part' && pressed.moved) {
          // The parts were changed from outside the drag (an undo from the top bar): it ends here,
          // or its next move would put back the parts it began with.
          if (pressed.lastParts && live.current.parts !== pressed.lastParts) {
            pressRef.current = null;
            return;
          }
          const next = dragPress(
            pressed.press,
            live.current.parts,
            live.current.selection,
            toTank(at),
          );
          if (next) {
            pressed.press = next.press;
            pressed.lastParts = next.parts;
            live.current.parts = next.parts;
            onParts(next.parts);
            select(next.selection);
          }
        } else if (pressed.press.kind === 'marquee' && pressed.moved)
          setMarquee({ from: pressed.start, to: at });
        else if (pressed.press.kind === 'pan')
          setView(panBy(viewRef.current, at.x - known.x, at.y - known.y));
      }
      pointers.current.set(event.pointerId, at);
    } else if (pointers.current.size >= 2) {
      // Two fingers: pan by how their middle moved, zoom by how they spread.
      const before = fingers();
      pointers.current.set(event.pointerId, at);
      const step = pinchStep(before, fingers());
      setView(zoomByFactor(panBy(viewRef.current, step.dx, step.dy), size, step.at, step.factor));
    }
  }
  function up(event: PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(event.pointerId);
    endPress(event.pointerId, local(event));
    // Let go: a picture that was drawn small while it moved is drawn sharp.
    if (photoreal) guard.run();
  }
  /**
   * A press is cancelled (Escape, a pointer cancel, a finger that left): a part drag jumps back to
   * where it began, the selection with it, and no undo step is left behind. Nothing is put back
   * when the parts were changed from outside meanwhile (an undo): the drag has ended there.
   */
  function cancelPress(id: number) {
    const pressed = pressRef.current;
    if (pressed?.id !== id) return;
    pressRef.current = null;
    setMarquee(null);
    if (pressed.press.kind !== 'part' || !pressed.lastParts) return;
    if (live.current.parts !== pressed.lastParts) return;
    live.current.parts = pressed.startParts;
    onCancel(pressed.startParts);
    select(pressed.startSelection);
  }
  function cancel(event: PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(event.pointerId);
    cancelPress(event.pointerId);
    if (photoreal) guard.run();
  }
  // The capture is gone without an up (the finger left the screen, the page lost the pointer): the
  // press is still open, so it is cancelled. After a normal up the press is already closed.
  function lostCapture(event: PointerEvent<HTMLCanvasElement>) {
    pointers.current.delete(event.pointerId);
    cancelPress(event.pointerId);
  }
  // Escape cancels a drag in progress. It runs before the screen's own keys (Escape clears the
  // selection) and, with a drag to cancel, keeps them from seeing it.
  const cancelNow = useRef(cancelPress);
  cancelNow.current = cancelPress;
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const pressed = pressRef.current;
      if (event.key !== 'Escape' || pressed?.press.kind !== 'part') return;
      event.preventDefault();
      event.stopPropagation();
      cancelNow.current(pressed.id);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  // A part card dropped on the drawing places that part where it was dropped. Only the drawing
  // takes a drop: the zoom pill and the mini-map over it do not.
  const carriesPart = (event: DragEvent) => event.dataTransfer.types.includes(PART_DRAG_TYPE);
  function dragOver(event: DragEvent<HTMLCanvasElement>) {
    if (!onPlace || !carriesPart(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }
  function drop(event: DragEvent<HTMLCanvasElement>) {
    const size = viewportRef.current,
      id = Number(event.dataTransfer.getData(PART_DRAG_TYPE));
    if (!onPlace || !size || !carriesPart(event) || !Number.isInteger(id)) return;
    event.preventDefault();
    onPlace(screenToTank(viewRef.current, size, local(event)), id);
  }
  // With a part armed, Enter or Space places it in the middle of the view (a keyboard has no click).
  function key(event: KeyboardEvent<HTMLCanvasElement>) {
    if (!onPlace || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    onPlace({ x: viewRef.current.centerX, y: viewRef.current.centerY });
  }

  const size = viewport && viewport.width >= 1 && viewport.height >= 1 ? viewport : null;
  return (
    <section
      ref={holder}
      className="editor-canvas"
      aria-label="Tank"
      data-parts={parts.length}
      data-invalid={invalid.size}
      data-hit-rings={parts.filter((p) => hitRingRadius(p) > 0).length}
      data-placing={onPlace ? '' : undefined}
      data-animation={animate ? 'on' : 'off'}
      data-selected={selection.keys.length}
      data-view={`${view.zoom} ${view.centerX} ${view.centerY}`}
      data-mirror-lines={lines.join(' ')}
    >
      <canvas
        ref={canvas}
        className="editor-canvas-draw"
        aria-label="Tank drawing"
        tabIndex={onPlace ? 0 : undefined}
        onKeyDown={key}
        onDragOver={dragOver}
        onDrop={drop}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onLostPointerCapture={lostCapture}
      />
      {photoreal && picturePending && slowLoad ? (
        <span className="tank-loader" aria-hidden="true" />
      ) : null}
      <Panel className="editor-zoom" role="group" aria-label="Zoom">
        <Pill
          data-round
          aria-label="Zoom out"
          disabled={view.zoom <= ZOOM_MIN}
          onClick={() => size && setView(zoomStep(view, size, -1))}
        >
          −
        </Pill>
        <output aria-label="Zoom level">{zoomPercent(view.zoom)}%</output>
        <Pill
          data-round
          aria-label="Zoom in"
          disabled={view.zoom >= ZOOM_MAX}
          onClick={() => size && setView(zoomStep(view, size, 1))}
        >
          +
        </Pill>
        <Pill data-round aria-label="Fit to tank" onClick={() => size && setView(fit(size))}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
          </svg>
        </Pill>
      </Panel>
      {size ? (
        <DrawingBoundary on={[parts, view]}>
          <EditorMinimap
            parts={parts}
            reach={reach}
            view={view}
            viewport={size}
            onJump={(next) => setView(next)}
          />
        </DrawingBoundary>
      ) : null}
      {children}
    </section>
  );
}
