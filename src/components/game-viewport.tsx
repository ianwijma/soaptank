'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { Settings } from '@/game/core/types';
import { drawnShake } from '@/game/render/drawn-shake';
import { screenHoldsFlashes } from '@/game/render/held-picture';
import { GameInput } from '@/game/services/game-input';
import type { World } from '@/game/simulation/world';
import type { AudioManager } from '@/game/services/audio';
import type { StageRuntime } from '@/game/services/stage-runtime';
import type { RenderScaleSource } from '@/game/services/render-scale';
import type { WindowViewSource } from '@/game/services/window-view';
import { viewGeometry } from '@/game/core/view-geometry';
export function GameViewport({
  world,
  pack,
  settings,
  audio,
  stage,
  renderScale,
  views,
  onChange,
  onReady,
  isUpgradeOpen,
}: {
  world: World;
  pack: AssetPack;
  settings: Settings;
  audio: AudioManager | null;
  stage: StageRuntime;
  /** How big the stage is shown. Without it the canvas is drawn at one pixel per stage pixel. */
  renderScale?: RenderScaleSource;
  /**
   * The window's view: the canvas covers its visible area, the pointer is measured in it and the
   * World's radar tests against it. Without it (the fixtures' stages) the view is the 550x450 one.
   */
  views?: WindowViewSource;
  onChange: () => void;
  onReady?: () => void;
  isUpgradeOpen?: () => boolean;
}) {
  const host = useRef<HTMLDivElement>(null),
    settingsRef = useRef(settings),
    changeRef = useRef(onChange),
    readyRef = useRef(onReady),
    upgradeOpenRef = useRef(isUpgradeOpen),
    [error, setError] = useState('');
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    changeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    readyRef.current = onReady;
  }, [onReady]);
  useLayoutEffect(() => {
    upgradeOpenRef.current = isUpgradeOpen;
  }, [isUpgradeOpen]);
  const mode = world.mode;
  useEffect(() => {
    if (mode === 'playing' || mode === 'transit' || mode === 'collapse' || mode === 'stopped')
      host.current?.focus({ preventScroll: true });
  }, [mode]);
  useLayoutEffect(() => {
    const previous = world.onBackgroundChange;
    const apply = (running: boolean) => {
      if (running) stage.background.resume();
      else stage.background.stop();
    };
    const backgroundState = (running: boolean) => {
      apply(running);
      previous(running);
    };
    world.onBackgroundChange = backgroundState;
    apply(world.backgroundRunning);
    return () => {
      if (world.onBackgroundChange === backgroundState) world.onBackgroundChange = previous;
      stage.background.resume();
    };
  }, [world, stage]);
  useLayoutEffect(() => {
    const still = stage.shakeOffset;
    stage.shakeOffset = () => drawnShake(world, settingsRef.current);
    return () => {
      stage.shakeOffset = still;
    };
  }, [world, stage]);
  useLayoutEffect(() => {
    let cancelled = false,
      unsubscribe: (() => void) | undefined,
      unsubscribeScale: (() => void) | undefined,
      unsubscribeView: (() => void) | undefined,
      releaseFlashes: (() => void) | undefined,
      releaseCameraLag: (() => void) | undefined,
      renderer: import('@/game/render/pixi-renderer').GameRenderer | undefined,
      input: GameInput | undefined;
    async function start() {
      const { GameRenderer } = await import('@/game/render/pixi-renderer');
      if (cancelled || !host.current) return;
      renderer = new GameRenderer(pack, true);
      renderer.holdBehindScreens = true;
      const drawing = renderer;
      renderer.menuOpen = () => upgradeOpenRef.current?.() ?? false;
      const fallbackView = viewGeometry(),
        currentView = () => views?.current ?? fallbackView;
      renderer.setView(currentView());
      world.viewArea = currentView().visible;
      let ready = false;
      // A change of window or screen: the canvas takes the new size and the picture is drawn at
      // once, so no frame shows the old picture at the new size.
      unsubscribeView = views?.subscribe((next) => {
        drawing.setView(next);
        world.viewArea = next.visible;
        if (ready) drawing.draw(world, settingsRef.current);
      });
      try {
        if (renderScale) {
          const target = renderer;
          target.setRenderScale(renderScale.current);
          unsubscribeScale = renderScale.subscribe((scale) => target.setRenderScale(scale));
        }
        await renderer.init(host.current, settingsRef.current);
        if (cancelled) {
          renderer.destroy();
          return;
        }
        input = new GameInput(
          host.current,
          () => settingsRef.current,
          () => {
            world.command({ type: 'pause' });
            input?.clear(false);
            changeRef.current();
          },
          () => {
            world.command({ type: 'cycle-lock' });
            changeRef.current();
          },
          () => world.command({ type: 'release-fire' }),
          { view: currentView, area: () => drawing.app.canvas },
        );
        world.onCameraMove = (x, y) => stage.background.move(x, y);
        const still = stage.cameraLag;
        stage.cameraLag = (alpha) => drawing.cameraLag(world, alpha);
        releaseCameraLag = () => {
          stage.cameraLag = still;
        };
        host.current.focus({ preventScroll: true });
        renderer.draw(world, settingsRef.current);
        ready = true;
        const painted = stage.flashesHeld;
        stage.flashesHeld = () => screenHoldsFlashes(world.mode);
        releaseFlashes = () => {
          stage.flashesHeld = painted;
        };
        readyRef.current?.();
        let lastRevision = -1;
        unsubscribe = stage.subscribe({
          mainStep: () => {
            world.viewZoom = settingsRef.current.zoom;
            world.viewArea = currentView().visible;
            // Choose once at entry: a newly born menu does not interrupt this world's run.
            if (upgradeOpenRef.current?.()) world.artworkFrame();
            else world.step(input!.frame());
            // Every frame of the world, a step or an artwork-only one: a world that holds still
            // then has the same placement before and after, so any alpha draws it still.
            renderer!.frame(world);
            audio?.playEvents(world.drainEvents(), settingsRef.current);
          },
          draw: (alpha) => {
            renderer!.draw(world, settingsRef.current, alpha);
            if (world.revision !== lastRevision) {
              lastRevision = world.revision;
              changeRef.current();
            }
          },
        });
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Graphics could not start.');
      }
    }
    void start();
    return () => {
      cancelled = true;
      releaseFlashes?.();
      releaseCameraLag?.();
      unsubscribe?.();
      unsubscribeScale?.();
      unsubscribeView?.();
      input?.dispose();
      world.onCameraMove = () => {};
      if (renderer?.app.renderer) renderer.destroy();
    };
  }, [world, pack, audio, stage, renderScale, views]);
  return (
    <div
      ref={host}
      className="game-canvas"
      tabIndex={0}
      role="application"
      aria-label="Soap Tank. WASD to move, mouse to aim and fire, Space for secondary weapons, P or Escape to pause."
    >
      {error ? (
        <div role="alert" className="graphics-error">
          Graphics could not start: {error}
          <br />
          This game needs a browser with WebGL enabled.
        </div>
      ) : null}
    </div>
  );
}
