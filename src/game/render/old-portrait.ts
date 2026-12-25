// The tank information portrait of a chosen old look: today's drawn tank on a Pixi canvas of its
// own, until the old looks go. No picture maker lives beside it, so a run behind it still means
// two GL contexts at most. The photoreal portrait is `portrait-view.ts`.

import { Application } from 'pixi.js';
import type { AssetPack } from '../assets/asset-pack';
import type { PoseReader } from '../core/art/pose-store';
import { VISIBLE_AREA } from '../core/constants';
import type { Tank } from '../core/types';
import { ArtTextures } from './art-textures';
import { TankView } from './tank-view';

/** The stage clock the portrait draws with (a `StageRuntime`). */
export interface DrawClock {
  subscribe(listener: { draw(): void }): () => void;
}

export interface OldPortrait {
  canvas: HTMLCanvasElement;
  destroy(): void;
}

export async function createOldPortrait(
  tank: Tank,
  pack: AssetPack,
  poses: PoseReader,
  stage: DrawClock | undefined,
  resolution: { readonly current: number },
): Promise<OldPortrait> {
  const app = new Application(),
    textures = new ArtTextures();
  await app.init({
    width: VISIBLE_AREA.width,
    height: VISIBLE_AREA.height,
    resolution: resolution.current,
    backgroundAlpha: 0,
    antialias: true,
    autoStart: false,
    preference: 'webgl',
    powerPreference: 'low-power',
    preserveDrawingBuffer: true,
  });
  const view = new TankView(tank.design, pack, textures, poses);
  let failed = false;
  const unsubscribe = stage?.subscribe({
    // This runs in the game loop: a portrait that fails keeps its last picture and stops nothing.
    draw: () => {
      try {
        if (app.renderer.resolution !== resolution.current)
          app.renderer.resize(VISIBLE_AREA.width, VISIBLE_AREA.height, resolution.current);
        view.update(tank);
        app.render();
      } catch (error) {
        if (!failed) console.warn('the portrait could not be drawn', error);
        failed = true;
      }
    },
  });
  view.container.position.set(VISIBLE_AREA.cx, VISIBLE_AREA.cy);
  view.update(tank);
  app.stage.addChild(view.container);
  app.render();
  return {
    canvas: app.canvas,
    destroy() {
      unsubscribe?.();
      view.destroy();
      app.destroy({ removeView: true }, { children: true });
      textures.destroy();
    },
  };
}
