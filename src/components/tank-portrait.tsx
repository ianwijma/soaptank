'use client';
import { useEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { PoseReader } from '@/game/core/art/pose-store';
import { VISIBLE_AREA } from '@/game/core/constants';
import { OFFSCREEN_ART_RESOLUTION } from '@/game/render/sharpness';
import type { Tank } from '@/game/core/types';
import type { StageRuntime } from '@/game/services/stage-runtime';

/** The current mounted tank above the blurred field; child clips keep their stage clock. */
export function TankPortrait({
  pack,
  poses,
  tank,
  stage,
}: {
  pack: AssetPack;
  /** The world's poses: the portrait reads the tank's pose and keeps none of its own. */
  poses: PoseReader;
  tank: Tank;
  stage?: StageRuntime;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | undefined;
    const release = () => {
      const cleanup = dispose;
      dispose = undefined;
      cleanup?.();
    };
    async function render() {
      const [{ Application }, { TankView }, { ArtTextures }] = await Promise.all([
        import('pixi.js'),
        import('@/game/render/tank-view'),
        import('@/game/render/art-textures'),
      ]);
      if (cancelled) return;
      const app = new Application(),
        textures = new ArtTextures();
      await app.init({
        width: VISIBLE_AREA.width,
        height: VISIBLE_AREA.height,
        resolution: OFFSCREEN_ART_RESOLUTION,
        backgroundAlpha: 0,
        antialias: true,
        autoStart: false,
        preference: 'webgl',
        powerPreference: 'low-power',
        preserveDrawingBuffer: true,
      });
      const view = new TankView(tank.design, pack, textures, poses);
      const unsubscribe = stage?.subscribe({
        draw: () => {
          view.update(tank);
          app.render();
        },
      });
      dispose = () => {
        unsubscribe?.();
        view.destroy();
        app.destroy({ removeView: true }, { children: true });
        textures.destroy();
      };
      if (cancelled) {
        release();
        return;
      }
      app.canvas.setAttribute('aria-hidden', 'true');
      app.canvas.style.width = `${VISIBLE_AREA.width}px`;
      app.canvas.style.height = `${VISIBLE_AREA.height}px`;
      host.current?.appendChild(app.canvas);
      view.container.position.set(VISIBLE_AREA.cx, VISIBLE_AREA.cy);
      view.update(tank);
      app.stage.addChild(view.container);
      app.render();
    }
    void render().catch(() => {
      release();
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      release();
    };
  }, [pack, poses, tank, stage]);
  return (
    <span
      ref={host}
      className="tank-portrait"
      aria-label={`${tank.design.name} current appearance`}
      role="img"
    >
      {error ? <span role="alert">Tank preview could not start.</span> : null}
    </span>
  );
}
