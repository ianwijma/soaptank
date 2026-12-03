'use client';
import { useEffect, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { StageRuntime } from '@/game/services/stage-runtime';
import type { UpgradeMenu } from '@/game/services/upgrade-menu';
import type { UpgradeSlotId } from '@/game/core/upgrade-loading';
import { upgradePartBounds, upgradePreviewPlacement } from '@/game/core/upgrade-screen';
import { OFFSCREEN_ART_RESOLUTION } from '@/game/render/sharpness';
import type { RenderScaleSource } from '@/game/services/render-scale';
import { useOffscreenResolution } from './offscreen-resolution';

/** The artwork square of one upgrade preview, in stage units. */
export const UPGRADE_ART_SIZE = 550;
/** Its canvas's pixels before the first draw, which sizes it to the app's resolution. */
export const UPGRADE_ART_CANVAS = UPGRADE_ART_SIZE * OFFSCREEN_ART_RESOLUTION;

/** One retained renderer supplies the three previews, including their independent art clocks. */
export function useUpgradeArtwork(
  pack: AssetPack,
  stage: StageRuntime,
  menu: UpgradeMenu,
  canvases: Map<UpgradeSlotId, HTMLCanvasElement>,
  renderScale?: RenderScaleSource,
  efficient = false,
) {
  const [error, setError] = useState('');
  const wanted = useOffscreenResolution(renderScale, efficient, UPGRADE_ART_SIZE, UPGRADE_ART_SIZE);
  useEffect(() => {
    let cancelled = false,
      unsubscribe: (() => void) | undefined;
    let renderer: import('@/game/render/creator-artwork').CreatorArtwork | undefined;
    let age = 1;
    const placements = new Map<number, ReturnType<typeof upgradePreviewPlacement>>();
    async function start() {
      const { CreatorArtwork } = await import('@/game/render/creator-artwork');
      if (cancelled) return;
      renderer = new CreatorArtwork(pack, UPGRADE_ART_SIZE);
      await renderer.init();
      if (cancelled) {
        renderer.destroy();
        return;
      }
      function draw() {
        const active = renderer;
        if (!active) return;
        const resolution = wanted.current,
          // As the app rounds its own backing store.
          pixels = Math.round(UPGRADE_ART_SIZE * resolution),
          // The canvas centre, where the tank's origin is drawn.
          center = (UPGRADE_ART_SIZE * resolution) / 2;
        active.resize(resolution);
        menu.loading.slots.forEach(({ id, tank, card }) => {
          if (!tank || !card.attached) return;
          const index = id - 1;
          const canvas = canvases.get(id),
            ctx = canvas?.getContext('2d');
          if (!canvas || !ctx) return;
          const layer = `viewer:upgrade-${index}` as const,
            parts = tank.parts.map((part) => ({ part }));
          // Setting a canvas size clears it, so only on a change.
          if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.setTransform(resolution, 0, 0, resolution, center, center);
          if (!placements.has(index)) {
            active.draw(ctx, layer, parts, age);
            placements.set(
              index,
              upgradePreviewPlacement(
                tank.parts.flatMap((part) => {
                  const bounds = active.localBounds(part, layer);
                  return bounds ? [upgradePartBounds(part, bounds)] : [];
                }),
              ),
            );
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          }
          const pose = placements.get(index)!;
          ctx.setTransform(
            resolution,
            0,
            0,
            resolution,
            center + pose.x * resolution,
            center + pose.y * resolution,
          );
          active.draw(ctx, layer, parts, age, pose.scale);
          canvas.dataset.upgradeReady = 'true';
          canvas.dataset.upgradeAge = String(age);
          canvas.dataset.upgradeScale = String(pose.scale);
          canvas.dataset.upgradeBounds = JSON.stringify(pose);
          menu.previewReady(id);
        });
      }
      unsubscribe = stage.subscribe({ step: () => age++, draw });
      draw();
    }
    void start().catch((error) => {
      if (!cancelled)
        setError(error instanceof Error ? error.message : 'Unable to render upgrade previews.');
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
      renderer?.destroy();
    };
  }, [pack, stage, menu, canvases, wanted]);
  return error;
}
