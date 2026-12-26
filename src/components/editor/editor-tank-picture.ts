// The editor canvas's tank in the photoreal film: the shared picture maker paints it into a canvas of
// its own, which the editor draws between the rings and the outlines. It never waits: while the maker
// cannot paint, the last picture stays if it still holds, else the canvas has no tank.

import type { EditorView, Viewport } from '@/game/core/editor-view';
import { lookIdentity } from '@/game/core/tank-build';
import type { TankPart } from '@/game/core/types';
import { editorRequest } from '@/game/render/photoreal/picture-request';
import type { TankBubble } from '@/game/render/tank-shapes';
import type { LivePictures } from '../photoreal-pictures';
import { livePictures } from '../photoreal-pictures-live';

/** A draw that takes longer than this (ms) is drawn at a lower scale while the finger moves. */
export const SLOW_DRAW_MS = 12;

/** The canvas pixels per CSS pixel of a moving picture on a device too slow for the full ones. */
export const movingRatio = (dpr: number) => (dpr > 1.5 ? dpr / 2 : dpr * 0.75);

export interface TankFrame {
  parts: readonly TankPart[];
  bubbles: readonly TankBubble[];
  view: Readonly<EditorView>;
  viewport: Viewport;
  dpr: number;
  /** A finger, the wheel or the animation is moving the picture. */
  moving: boolean;
  /** The film's time in seconds: it stands still with the tank. */
  time: number;
  /** The sand of the whole screen, and where the canvas lies in it (CSS pixels). */
  sand: { width: number; height: number; offsetX: number; offsetY: number };
}

/** What the picture on the canvas shows. */
interface Shown {
  key: string;
  bubbles: readonly TankBubble[];
  look: string;
  view: Readonly<EditorView>;
  viewport: Viewport;
  ratio: number;
}

export class EditorTankPicture {
  private readonly canvas = document.createElement('canvas');
  private shown: Shown | null = null;
  private slow = false;
  /** The frame request that ends this frame's turn; 0 when the tank may be painted again. */
  private turn = 0;
  private owed = false;

  /** `again` draws the canvas once more: for a paint that had to wait for the next frame. */
  constructor(
    private readonly again: () => void,
    private readonly live: LivePictures = livePictures.live(),
  ) {}

  /** At most one paint in an animation frame. */
  private took() {
    this.turn = requestAnimationFrame(() => {
      this.turn = 0;
      if (!this.owed) return;
      this.owed = false;
      this.again();
    });
  }

  /** Calls `listener` when painting again makes sense (the maker or a gun is there). */
  subscribe(listener: () => void) {
    return this.live.subscribe(() => {
      // The same view is painted again: a picture without a gun may get it now.
      if (this.shown) this.shown.key = '';
      listener();
    });
  }

  /** No picture is to come: see `LivePictures.gaveUp`. */
  gaveUp() {
    return this.live.gaveUp();
  }

  /**
   * Draws the tank of this frame into `ctx` (in canvas pixels): the new picture, or the last one
   * until the new one is painted. `current`: what is drawn is the tank as it is now; `drawn`:
   * there is a picture at all.
   */
  draw(ctx: CanvasRenderingContext2D, frame: TankFrame): { current: boolean; drawn: boolean } {
    const { parts, view, viewport, dpr, sand } = frame;
    if (parts.length === 0) {
      // An empty tank's picture is an empty canvas: nothing older comes back after it.
      this.shown = null;
      this.live.clear();
      return { current: true, drawn: true };
    }
    const look = lookIdentity(parts),
      ratio = frame.moving && this.slow ? movingRatio(dpr) : dpr,
      key = [
        look,
        view.zoom,
        view.centerX,
        view.centerY,
        viewport.width,
        viewport.height,
        ratio,
        sand.width,
        sand.height,
        sand.offsetX,
        sand.offsetY,
        frame.time,
      ].join(' ');
    // The same picture (only the selection or the marquee moved) is not painted again.
    const stale = this.shown?.key !== key || this.shown.bubbles !== frame.bubbles;
    if (stale && this.live.spent()) {
      // Given up: the last picture stays, and no paint is made ready.
    } else if (stale && this.turn) this.owed = true;
    else if (stale) {
      const started = performance.now();
      this.took();
      const result = this.live.paint(
        this.canvas,
        editorRequest({
          design: { parts: [...parts] },
          bubbles: frame.bubbles,
          view,
          width: viewport.width,
          height: viewport.height,
          pixelRatio: ratio,
          sand: { ...sand, pixelRatio: dpr },
          time: frame.time,
        }),
      );
      if (result === 'ready') {
        if (ratio === dpr) this.slow = performance.now() - started > SLOW_DRAW_MS;
        this.shown = { key, bubbles: frame.bubbles, look, view, viewport, ratio };
      }
    }
    const shown = this.shown;
    if (!shown) return { current: false, drawn: false };
    // A picture of another view is moved to this one.
    const k = view.zoom / shown.view.zoom,
      x =
        viewport.width / 2 -
        (shown.viewport.width / 2) * k +
        (shown.view.centerX - view.centerX) * view.zoom,
      y =
        viewport.height / 2 -
        (shown.viewport.height / 2) * k +
        (shown.view.centerY - view.centerY) * view.zoom,
      scale = (dpr / shown.ratio) * k;
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(
        this.canvas,
        x * dpr,
        y * dpr,
        this.canvas.width * scale,
        this.canvas.height * scale,
      );
    } finally {
      // (A draw that fails must not leave one more saved state each time.)
      ctx.restore();
    }
    return { current: shown.look === look, drawn: true };
  }

  release() {
    cancelAnimationFrame(this.turn);
    this.live.release();
    this.canvas.width = this.canvas.height = 0;
    this.shown = null;
  }
}
