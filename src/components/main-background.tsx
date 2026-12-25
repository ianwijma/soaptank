'use client';
import { useLayoutEffect, useRef } from 'react';
import type { StageRuntime } from '@/game/services/stage-runtime';
import type { WindowViewSource } from '@/game/services/window-view';
import { MainBackgroundView } from '@/game/render/main-background-view';

/**
 * The particle background, over the whole visible area of the window's view (the stylesheet puts
 * its canvas at the view's rectangle). Without a view source it is the 550x450 picture of the
 * fixtures' stages.
 */
export function MainBackground({
  stage,
  views,
}: {
  stage: StageRuntime;
  views?: WindowViewSource;
}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const view = new MainBackgroundView(views?.current);
    view.canvas.setAttribute('aria-hidden', 'true');
    host.current!.appendChild(view.canvas);
    stage.background.setArea(view.size);
    // Without an alpha (the first paint) the particles are where they are now.
    const draw = (alpha = 1) => {
      view.setLook(stage.look(), stage.backgroundLight(alpha));
      view.draw(stage.background, stage.cameraLag(alpha));
    };
    draw();
    // Not painted while the run is held; a new window size still is, or the canvas stayed empty.
    const unsubscribe = stage.subscribe({ backdrop: draw });
    // The particles are born and die over the new area, and the picture is drawn at once: no frame
    // shows the old size in the new window.
    const unsubscribeView = views?.subscribe((next) => {
      view.resize(next);
      stage.background.setArea(view.size);
      draw();
    });
    return () => {
      unsubscribe();
      unsubscribeView?.();
      view.canvas.remove();
    };
  }, [stage, views]);
  return <div ref={host} className="main-background" aria-hidden="true" />;
}
