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
import {
  artworkReach,
  drawBackdrop,
  drawInvalidOutlines,
  type MirrorLine,
} from '@/game/render/editor-canvas-view';
import { tankShapes } from '@/game/render/tank-shapes';
import { paintShapes } from '../tank-card-renderer';
import { EditorMinimap } from './editor-minimap';

/** Pixels a press may move and still be a click, not a pan. */
const TAP_SLOP = 5;

/**
 * The editor's canvas: the tank drawn with the game's own shapes, the tier rings and the mirror
 * lines under it, parts that are not valid outlined in red, and the view (zoom and pan) of
 * `core/editor-view.ts`. The wheel and a pinch zoom, a drag pans, the pill's buttons zoom and fit,
 * and the mini-map shows where the view is and jumps to where it is clicked. Selecting and moving
 * parts come with the steps after this one.
 */
export function EditorCanvas({
  parts,
  tier,
  lines,
  invalid,
  onPlace,
  children,
}: {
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
    tap = useRef<{ id: number; start: Vec; moved: boolean } | null>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    [viewport, setViewport] = useState<Viewport | null>(null),
    [view, setViewState] = useState<EditorView>({ ...DEFAULT_VIEW }),
    dpr = usePixelRatio(),
    viewRef = useRef(view),
    viewportRef = useRef(viewport),
    fitted = useRef(false),
    pointers = useRef(new Map<number, Vec>());
  viewportRef.current = viewport;
  const setView = (next: EditorView) => {
    viewRef.current = next;
    setViewState(next);
  };

  const shapes = useMemo(() => tankShapes({ parts: [...parts] }), [parts]),
    reach = useMemo(() => artworkReach(shapes, parts), [shapes, parts]),
    ring = CLASS_RINGS[Math.max(0, Math.min(CLASS_RINGS.length, tier) - 1)];
  const fit = (size: Viewport): EditorView => {
    const reachOf = new Map(parts.map((p) => [p, reach.get(p.key)] as const));
    return fitTank(
      parts,
      size,
      ring,
      (part) => reachOf.get(part as TankPart) ?? Math.abs(part.radius * part.scale),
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
  useEffect(() => {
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
    if (!ctx) return;
    drawBackdrop(ctx, view, viewport, dpr, { rings: CLASS_RINGS, tier, lines });
    paintShapes(
      ctx,
      shapes,
      {
        x: (viewport.width / 2 - view.centerX * view.zoom) * dpr,
        y: (viewport.height / 2 - view.centerY * view.zoom) * dpr,
      },
      view.zoom * dpr,
    );
    drawInvalidOutlines(
      ctx,
      view,
      viewport,
      dpr,
      parts.filter((p) => invalid.has(p.key)),
      reach,
    );
  }, [view, viewport, shapes, reach, parts, tier, lines, invalid, dpr]);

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
  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, local(event));
    // A press that stays put is a click; one that moves, or a second finger, is a pan or a pinch.
    // A finger that lands while another is down never makes a click, nor does the one left after.
    tap.current = {
      id: event.pointerId,
      start: local(event),
      moved: pointers.current.size > 1,
    };
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const known = pointers.current.get(event.pointerId),
      size = viewportRef.current;
    if (!known || !size) return;
    const at = local(event),
      pressed = tap.current;
    if (
      pressed?.id === event.pointerId &&
      Math.hypot(at.x - pressed.start.x, at.y - pressed.start.y) > TAP_SLOP
    )
      pressed.moved = true;
    const fingers = (): Touches => {
      const [a, b] = pointers.current.values();
      return [a, b];
    };
    if (pointers.current.size === 1) {
      setView(panBy(viewRef.current, at.x - known.x, at.y - known.y));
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
    const pressed = tap.current,
      size = viewportRef.current;
    if (pressed?.id === event.pointerId && !pressed.moved && pointers.current.size === 1 && size)
      onPlace?.(screenToTank(viewRef.current, size, local(event)));
    if (pressed?.id === event.pointerId) tap.current = null;
    pointers.current.delete(event.pointerId);
  }
  function cancel(event: PointerEvent<HTMLCanvasElement>) {
    tap.current = null;
    pointers.current.delete(event.pointerId);
  }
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
      data-placing={onPlace ? '' : undefined}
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
      />
      <div className="editor-zoom" role="group" aria-label="Zoom">
        <button
          type="button"
          aria-label="Zoom out"
          disabled={view.zoom <= ZOOM_MIN}
          onClick={() => size && setView(zoomStep(view, size, -1))}
        >
          −
        </button>
        <output aria-label="Zoom level">{zoomPercent(view.zoom)}%</output>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={view.zoom >= ZOOM_MAX}
          onClick={() => size && setView(zoomStep(view, size, 1))}
        >
          +
        </button>
        <button type="button" aria-label="Fit to tank" onClick={() => size && setView(fit(size))}>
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
        </button>
      </div>
      {size ? (
        <EditorMinimap
          parts={parts}
          reach={reach}
          view={view}
          viewport={size}
          onJump={(next) => setView(next)}
        />
      ) : null}
      {children}
    </section>
  );
}
