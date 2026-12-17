// The photoreal test's renderer module (docs/photoreal-test-spec.md): loaded by one dynamic
// `import()` in `pixi-renderer.ts`, only with the hidden switch on. Without the switch nothing of
// it is fetched. This package: the readout; it draws nothing in the game.

import type { WebGLRenderer } from 'pixi.js';
import type { World } from '../../simulation/world';
import { depthOf, requestDepthJump } from './depth-jump';
import { DrawCounter } from './draw-counter';
import { FrameStats, Readout } from './readout';

declare global {
  interface Window {
    /** Set by the photoreal module, for tests: its presence says the switch is on. */
    __soaptankPhotoreal?: boolean;
  }
}

export interface PhotorealHandle {
  /** Called after each render of the picture. */
  frame(world: World): void;
  destroy(): void;
}

/** The readout is rewritten at this interval (ms); the numbers are averages over their windows. */
const TEXT_EVERY_MS = 250;
/** The bubble count is taken from the rules every this many frames. */
const COUNT_EVERY_FRAMES = 20;

/** The bubbles the world shows: the body parts the rules have not hidden or removed. */
export function visibleBubbles(world: World): number {
  let bubbles = 0;
  const tanks = [world.player, ...world.currentWrapper.enemies];
  for (const tank of tanks) {
    if (tank.dead) continue;
    for (const part of tank.design.parts) {
      if (part.type >= 2000) continue;
      if (tank.hiddenParts.has(part.key) || tank.removedParts.has(part.key)) continue;
      bubbles++;
    }
  }
  return bubbles;
}

export function attachPhotoreal(renderer: WebGLRenderer, host: HTMLElement): PhotorealHandle {
  window.__soaptankPhotoreal = true;
  const counter = new DrawCounter(renderer.gl);
  const stats = new FrameStats();
  const readout = new Readout(host, requestDepthJump);
  let last = performance.now(),
    textAt = 0,
    frames = 0,
    callsInWindow = 0,
    framesInWindow = 0,
    bubbles = 0;
  return {
    frame(world) {
      readout.hide(world.mapMode === 2);
      const now = performance.now();
      stats.push(now, now - last);
      last = now;
      callsInWindow += counter.take();
      framesInWindow++;
      if (frames++ % COUNT_EVERY_FRAMES === 0) bubbles = visibleBubbles(world);
      if (now - textAt < TEXT_EVERY_MS) return;
      textAt = now;
      readout.show({
        fps: stats.fps(now),
        worstMs: stats.worst(now),
        drawCalls: framesInWindow > 0 ? callsInWindow / framesInWindow : 0,
        bubbles,
        // Route B (the film shader) comes with a later package: until then `film=shader` is A too.
        route: 'A',
        depth: depthOf(world),
      });
      callsInWindow = 0;
      framesInWindow = 0;
    },
    destroy() {
      counter.destroy();
      readout.destroy();
      delete window.__soaptankPhotoreal;
    },
  };
}
