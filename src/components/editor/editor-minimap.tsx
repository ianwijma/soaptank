'use client';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { MAX_RING } from '@/game/core/constants';
import {
  centerOn,
  minimapFrame,
  minimapToTank,
  partsBounds,
  ringBounds,
  tankToMinimap,
  unionBounds,
  type EditorView,
  type Viewport,
} from '@/game/core/editor-view';
import type { TankPart } from '@/game/core/types';
import { drawMinimap } from '@/game/render/editor-canvas-view';
import { minimapRequest } from '@/game/render/photoreal/picture-request';
import { photorealPicturesWantedNow } from '@/game/services/photoreal-store';
import type { LivePictures } from '../photoreal-pictures';
import { livePictures } from '../photoreal-pictures-live';
import { SLOW_DRAW_MS } from './editor-tank-picture';
import { usePixelRatio } from './use-pixel-ratio';

/** The photoreal tank of the map is painted at most this often, also while a part is dragged. */
const PAINT_MS = 200;

/** The mini-map's size in CSS pixels. */
const SIZE: Viewport = { width: 132, height: 112 };
/** The room the mini-map keeps round the world, in tank units. */
const MARGIN = 12;

/**
 * The mini-map (desktop only): the whole tank and the largest tier's ring, a frame for what the
 * canvas shows, and a click or drag that centres the view on that point.
 */
export function EditorMinimap({
  parts,
  reach,
  view,
  viewport,
  onJump,
}: {
  parts: readonly TankPart[];
  reach: ReadonlyMap<string, number>;
  view: EditorView;
  viewport: Viewport;
  onJump: (view: EditorView) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    dragging = useRef(false),
    dpr = usePixelRatio();
  const ring = MAX_RING;
  // The world the map shows: the largest ring and every part, so nothing is cut off.
  const world = useMemo(() => {
    const reachOf = new Map(parts.map((p) => [p, reach.get(p.key)] as const)),
      all =
        unionBounds(
          partsBounds(
            parts,
            (part) => reachOf.get(part as TankPart) ?? Math.abs(part.radius * part.scale),
          ),
          ringBounds(ring),
        ) ?? ringBounds(ring);
    return {
      xMin: all.xMin - MARGIN,
      yMin: all.yMin - MARGIN,
      xMax: all.xMax + MARGIN,
      yMax: all.yMax + MARGIN,
    };
  }, [parts, reach, ring]);

  // The New look's map shows the photoreal tank; an old look keeps its dots.
  const [photoreal] = useState(photorealPicturesWantedNow),
    live = useRef<LivePictures | null>(null),
    // The last painted picture of the tank, and whether there is one.
    film = useRef<{ canvas: HTMLCanvasElement; painted: boolean } | null>(null),
    paintedAt = useRef(-Infinity),
    // The last paint of the tank took long (the maker changes size for the map and back).
    slow = useRef(false),
    draw = useRef<(paintTank?: boolean) => void>(() => {});

  // `paintTank` false: the ring and the last picture only.
  draw.current = (paintTank = true) => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    const width = Math.round(SIZE.width * dpr),
      height = Math.round(SIZE.height * dpr);
    if (element.width !== width || element.height !== height) {
      element.width = width;
      element.height = height;
    }
    if (!photoreal) return drawMinimap(ctx, world, SIZE, dpr, ring, parts, reach);
    const picture = (film.current ??= {
      canvas: document.createElement('canvas'),
      painted: false,
    });
    if (parts.length === 0) picture.painted = false;
    // A map that is not shown (a narrow window, the phone) is not painted.
    else if (paintTank && live.current && element.clientWidth > 0) {
      const started = performance.now();
      const origin = tankToMinimap(world, SIZE, { x: 0, y: 0 }),
        unit = tankToMinimap(world, SIZE, { x: 1, y: 0 });
      const result = live.current.paint(
        picture.canvas,
        minimapRequest({
          design: { parts: [...parts] },
          ...SIZE,
          pixelRatio: dpr,
          originX: origin.x,
          originY: origin.y,
          scale: unit.x - origin.x,
        }),
      );
      if (result === 'ready') {
        picture.painted = true;
        slow.current = performance.now() - started > SLOW_DRAW_MS;
      }
    }
    drawMinimap(ctx, world, SIZE, dpr, ring, parts, reach, picture.painted ? picture.canvas : null);
  };

  // Held while the map is there. Declared before the drawing effect, so that the first draw has it.
  useEffect(() => {
    if (!photoreal) return;
    const made = livePictures.live(),
      again = () => draw.current(),
      stop = made.subscribe(again),
      // A window made wide again shows the map: it is painted then.
      watch = new ResizeObserver(again);
    live.current = made;
    if (canvas.current) watch.observe(canvas.current);
    return () => {
      watch.disconnect();
      stop();
      made.release();
      live.current = null;
    };
  }, [photoreal]);
  useEffect(() => {
    // Two sizes in one maker resize its canvas at each switch: during a drag the map's photoreal
    // tank is painted a few times a second, and once more when the parts settle. Where such a paint
    // is slow, only once they settle, so that the drag is not held up.
    const settle = photoreal && slow.current;
    const wait = settle
      ? PAINT_MS
      : photoreal
        ? paintedAt.current + PAINT_MS - performance.now()
        : 0;
    const paint = () => {
      paintedAt.current = performance.now();
      draw.current();
    };
    if (wait <= 0) return paint();
    // The ring follows at once.
    if (settle) draw.current(false);
    const timer = setTimeout(paint, wait);
    return () => clearTimeout(timer);
  }, [world, parts, reach, ring, dpr, photoreal]);

  const frame = minimapFrame(view, viewport, world, SIZE);
  const jump = (event: PointerEvent<HTMLDivElement>) => {
    // From the drawing's own corner, which the frame is laid out from too (not the border's).
    const rect = (canvas.current ?? event.currentTarget).getBoundingClientRect();
    onJump(
      centerOn(
        view,
        minimapToTank(world, SIZE, { x: event.clientX - rect.left, y: event.clientY - rect.top }),
      ),
    );
  };
  return (
    <div
      className="editor-minimap"
      role="img"
      aria-label="Mini-map of the tank. Click or drag to move the view."
      style={{ width: SIZE.width, height: SIZE.height }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = true;
        jump(event);
      }}
      onPointerMove={(event) => dragging.current && jump(event)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
    >
      <canvas ref={canvas} style={{ width: SIZE.width, height: SIZE.height }} />
      <div
        className="editor-minimap-frame"
        style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
      />
    </div>
  );
}
