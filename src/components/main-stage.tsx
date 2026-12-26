'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import type { StageRuntime } from '@/game/services/stage-runtime';
import type { WindowViewSource } from '@/game/services/window-view';
import { crashStore } from '@/game/services/crash';
import { DrawLimiter } from '@/game/services/draw-limiter';
import {
  coverRect,
  SHAKE_MARGIN,
  viewGeometry,
  type ViewGeometry,
} from '@/game/core/view-geometry';
import { getPerfMonitor } from '@/game/services/perf-monitor';
import { DEV_TOOLS_ENABLED } from './dev-tools/enabled';
import { MainBackground } from './main-background';
import { MenuReef } from './menu-reef';

/**
 * The flash canvas covers the view's visible area and reaches `SHAKE_MARGIN` pixels past it on
 * every side, for the shake. In whole pixels, because that is what a canvas is.
 */
const flashSize = (view: ViewGeometry) => {
  const { width, height } = coverRect(view, SHAKE_MARGIN);
  return { width: Math.ceil(width), height: Math.ceil(height) };
};

/**
 * Main includes game pixels, HUD, menus and independent flash rectangles. `views` is the window's
 * view: the flashes and the background cover all of it. Without it (the fixtures' stages) the view
 * is the 550x450 one.
 */
export function MainStage({
  runtime,
  views,
  reef = null,
  children,
}: {
  runtime: StageRuntime;
  views?: WindowViewSource;
  /** The reef over the background: `live` behind the menus, `still` (a picture) where it is covered. */
  reef?: 'live' | 'still' | null;
  children: ReactNode;
}) {
  const main = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const first = flashSize(views?.current ?? viewGeometry());
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !main.current) return;
    let previousX = NaN,
      previousY = NaN,
      paintedFlash = false,
      size = flashSize(views?.current ?? viewGeometry());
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
      if (paintedFlash || flashes.length) ctx.clearRect(0, 0, size.width, size.height);
      for (const flash of flashes) {
        ctx.globalAlpha = Math.max(0, flash.alpha) * flash.fillAlpha;
        ctx.fillStyle = `#${(flash.color & 0xffffff).toString(16).padStart(6, '0')}`;
        ctx.fillRect(0, 0, size.width, size.height);
      }
      ctx.globalAlpha = 1;
      paintedFlash = flashes.length > 0;
    };
    // A new view resizes (and so clears) the canvas: what is on it is painted again at once.
    const unsubscribeView = views?.subscribe((view) => {
      size = flashSize(view);
      canvas.current!.width = size.width;
      canvas.current!.height = size.height;
      paintedFlash = false;
      paintFlashes();
    });
    // Resolve the transform before input reads mouse coordinates, including catch-up frames.
    const unsubscribe = runtime.subscribe({
      // Steps per second are counted where the world steps (`game-viewport.tsx`), not here: a
      // stage tick the slow-motion pace skips is no simulation step.
      beforeStep: presentTransform,
    });
    const limiter = new DrawLimiter();
    let frame = 0,
      last = performance.now();
    const tick = (now: number) => {
      // Steps and the stage clock run on every animation frame; only the drawing is limited.
      const draw = limiter.shouldDraw(now);
      try {
        runtime.advance(now - last, draw);
        last = now;
        if (draw) {
          if (DEV_TOOLS_ENABLED) getPerfMonitor().frame(now);
          presentTransform();
          paintFlashes();
        }
      } catch (error) {
        // The loop stays stopped: the next frame is not asked for, and the player is told.
        console.error('the game loop stopped', error);
        crashStore.report({ kind: 'loop', error });
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      unsubscribeView?.();
    };
  }, [runtime, views]);
  return (
    <div ref={main} className="main-stage">
      {/* One or the other: the reef covers all of it, and a background that moves unseen under the
          reef's picture has the browser put the whole window together again for every frame. */}
      {reef ? (
        <MenuReef stage={runtime} live={reef === 'live'} />
      ) : (
        <MainBackground stage={runtime} views={views} />
      )}
      {children}
      <canvas
        ref={canvas}
        className="main-flashes"
        width={first.width}
        height={first.height}
        aria-hidden="true"
      />
    </div>
  );
}
