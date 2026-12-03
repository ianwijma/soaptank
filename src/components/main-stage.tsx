'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { DrawLimiter } from '@/game/services/draw-limiter';
import { VISIBLE_AREA } from '@/game/core/constants';
import { MainBackground } from './main-background';

// The flash canvas reaches 40 pixels past the visible area on every side, for the shake.
const FLASH_WIDTH = VISIBLE_AREA.width + 80;
const FLASH_HEIGHT = VISIBLE_AREA.height + 80;

/** Main includes game pixels, HUD, menus and independent flash rectangles. */
export function MainStage({ runtime, children }: { runtime: StageRuntime; children: ReactNode }) {
  const main = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !main.current) return;
    let previousX = NaN,
      previousY = NaN,
      paintedFlash = false;
    const presentTransform = () => {
      const { x, y } = runtime.shakeOffset();
      if (x === previousX && y === previousY) return;
      main.current!.style.transform = `translate(${x}px, ${y}px)`;
      previousX = x;
      previousY = y;
    };
    const paintFlashes = () => {
      // Held flashes are in the game picture, under the pause panel; they still age here.
      const flashes = runtime.flashesHeld() ? [] : runtime.effects.flashes;
      if (paintedFlash || flashes.length) ctx.clearRect(0, 0, FLASH_WIDTH, FLASH_HEIGHT);
      for (const flash of flashes) {
        ctx.globalAlpha = Math.max(0, flash.alpha) * flash.fillAlpha;
        ctx.fillStyle = `#${(flash.color & 0xffffff).toString(16).padStart(6, '0')}`;
        ctx.fillRect(0, 0, FLASH_WIDTH, FLASH_HEIGHT);
      }
      ctx.globalAlpha = 1;
      paintedFlash = flashes.length > 0;
    };
    // Resolve the transform before input reads mouse coordinates, including catch-up frames.
    const unsubscribe = runtime.subscribe({ beforeStep: presentTransform });
    const releaseCapture = runtime.capture.register({
      order: 10,
      prepare: paintFlashes,
      draw: (context) => context.drawImage(canvas.current!, -40, -40, FLASH_WIDTH, FLASH_HEIGHT),
    });
    const limiter = new DrawLimiter();
    let frame = 0,
      last = performance.now();
    const tick = (now: number) => {
      // Steps and the stage clock run on every animation frame; only the drawing is limited.
      const draw = limiter.shouldDraw(now);
      runtime.advance(now - last, draw);
      last = now;
      if (draw) {
        presentTransform();
        paintFlashes();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      releaseCapture();
    };
  }, [runtime]);
  return (
    <div ref={main} className="main-stage">
      <MainBackground stage={runtime} />
      {children}
      <canvas
        ref={canvas}
        className="main-flashes"
        width={FLASH_WIDTH}
        height={FLASH_HEIGHT}
        aria-hidden="true"
      />
    </div>
  );
}
