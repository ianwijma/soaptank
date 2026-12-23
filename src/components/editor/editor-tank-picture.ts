// The editor canvas's tank in the photoreal film: the shared picture maker paints it into a canvas of
// its own, which the editor draws between the rings and the outlines. It never waits: while the maker
// cannot paint, the last picture stays if it still holds, else the canvas has no tank.

import type { EditorView, Viewport } from '@/game/core/editor-view';
import { lookIdentity } from '@/game/core/tank-build';
import type { TankPart } from '@/game/core/types';
import { editorRequest } from '@/game/render/photoreal/picture-request';
import type { TankBubble } from '@/game/render/tank-shapes';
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
  parts: readonly TankPart[];
  view: Readonly<EditorView>;
  viewport: Viewport;
  ratio: number;
}

const partKey = (p: TankPart) => `${p.key} ${p.type} ${p.x} ${p.y} ${p.rotation} ${p.scale}`;

/** True when every part of the picture is still there, as it is (parts were only added). */
function onlyAdded(shown: readonly TankPart[], now: readonly TankPart[]) {
  const there = new Set(now.map(partKey));
  return shown.every((p) => there.has(partKey(p)));
}

export class EditorTankPicture {
  private readonly live = livePictures.live();
  private readonly canvas = document.createElement('canvas');
  private shown: Shown | null = null;
  private slow = false;
  /** The frame request that ends this frame's turn; 0 when the tank may be painted again. */
  private turn = 0;
  private owed = false;

  /** `again` draws the canvas once more: for a paint that had to wait for the next frame. */
  constructor(private readonly again: () => void) {}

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
    return this.live.subscribe(listener);
  }

  /**
   * Draws the tank of this frame into `ctx` (in canvas pixels). True when what is drawn is the
   * tank as it is now.
   */
  draw(ctx: CanvasRenderingContext2D, frame: TankFrame): boolean {
    const { parts, view, viewport, dpr, sand } = frame;
    if (parts.length === 0) return true;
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
    let lost = false,
      later = false;
    // The same picture (only the selection or the marquee moved) is not painted again.
    const stale = this.shown?.key !== key || this.shown.bubbles !== frame.bubbles;
    if (stale && this.turn) later = this.owed = true;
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
        this.shown = { key, bubbles: frame.bubbles, look, parts, view, viewport, ratio };
      } else lost = result !== 'waiting';
    }
    const shown = this.shown;
    if (!shown) return false;
    const current = shown.look === look;
    // Without a maker the last picture stays only while it shows these parts; while a new gun
    // loads, also while the parts it shows are all still there. A paint that only waits for the
    // next frame keeps it for that moment.
    if (!current && !later && (lost || !onlyAdded(shown.parts, parts))) return false;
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
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(
      this.canvas,
      x * dpr,
      y * dpr,
      this.canvas.width * scale,
      this.canvas.height * scale,
    );
    ctx.restore();
    return current;
  }

  release() {
    cancelAnimationFrame(this.turn);
    this.live.release();
    this.canvas.width = this.canvas.height = 0;
    this.shown = null;
  }
}
