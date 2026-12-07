'use client';
import { useEffect, useMemo, useRef } from 'react';
import { partRadius } from '@/game/core/tank-build';
import { tankShapes } from '@/game/render/tank-shapes';
import { paintShapes } from '../tank-card-renderer';
import { usePixelRatio } from './use-pixel-ratio';

/** The side of an icon, in CSS pixels. */
const SIZE = 44;

/** A part drawn alone with the game's own art, upright, as big as fits the icon. */
export function PartIcon({ type }: { type: number }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    dpr = usePixelRatio();
  const shapes = useMemo(
    () =>
      tankShapes({
        parts: [{ key: 'icon', type, x: 0, y: 0, rotation: 0, scale: 1, radius: 0, twin: '' }],
      }),
    [type],
  );
  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    const pixels = Math.round(SIZE * dpr);
    if (element.width !== pixels) element.width = element.height = pixels;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixels, pixels);
    // Big parts shrink to fit; small ones are drawn a little larger so they can be told apart.
    const scale = Math.min(2.2, (SIZE / 2 - 3) / Math.max(8, partRadius(type)));
    paintShapes(ctx, shapes, (pixels / 2) | 0, scale * dpr);
  }, [shapes, type, dpr]);
  return (
    <canvas
      ref={canvas}
      className="editor-part-icon"
      width={SIZE}
      height={SIZE}
      aria-hidden="true"
    />
  );
}
