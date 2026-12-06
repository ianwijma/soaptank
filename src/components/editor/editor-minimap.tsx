'use client';
import { useEffect, useMemo, useRef, type PointerEvent } from 'react';
import { CLASS_RINGS } from '@/game/core/constants';
import {
  centerOn,
  minimapFrame,
  minimapToTank,
  partsBounds,
  ringBounds,
  unionBounds,
  type EditorView,
  type Viewport,
} from '@/game/core/editor-view';
import type { TankPart } from '@/game/core/types';
import { drawMinimap } from '@/game/render/editor-canvas-view';
import { usePixelRatio } from './use-pixel-ratio';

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
  const ring = CLASS_RINGS[CLASS_RINGS.length - 1];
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

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    element.width = Math.round(SIZE.width * dpr);
    element.height = Math.round(SIZE.height * dpr);
    drawMinimap(ctx, world, SIZE, dpr, ring, parts, reach);
  }, [world, parts, reach, ring, dpr]);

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
