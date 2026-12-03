'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { Settings } from '@/game/core/types';
import { drawnShake } from '@/game/render/drawn-shake';
import { GameInput } from '@/game/services/game-input';
import type { World } from '@/game/simulation/world';
import type { AudioManager } from '@/game/services/audio';
import type { StageRuntime } from '@/game/services/stage-runtime';
import type { RenderScaleSource } from '@/game/services/render-scale';
export function GameViewport({
  world,
  pack,
  settings,
  audio,
  stage,
  renderScale,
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
      releaseCapture: (() => void) | undefined,
      releaseFlashes: (() => void) | undefined,
      releaseCameraLag: (() => void) | undefined,
      renderer: import('@/game/render/pixi-renderer').GameRenderer | undefined,
      input: GameInput | undefined;
    async function start() {
      const { GameRenderer } = await import('@/game/render/pixi-renderer');
      if (cancelled || !host.current) return;
      renderer = new GameRenderer(pack, true);
      renderer.holdWhilePaused = true;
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
        );
        world.onCameraMove = (x, y) => stage.background.move(x, y);
        const still = stage.cameraLag,
          drawing = renderer;
        stage.cameraLag = (alpha) => drawing.cameraLag(world, alpha);
        releaseCameraLag = () => {
          stage.cameraLag = still;
        };
        host.current.focus({ preventScroll: true });
        renderer.draw(world, settingsRef.current);
        releaseCapture = stage.capture.register({
          order: 0,
          base: true,
          prepare: () => renderer!.draw(world, settingsRef.current),
          draw: (context) => renderer!.capture(context),
        });
        const painted = stage.flashesHeld;
        stage.flashesHeld = () => world.mode === 'paused';
        releaseFlashes = () => {
          stage.flashesHeld = painted;
        };
        readyRef.current?.();
        let lastRevision = -1;
        unsubscribe = stage.subscribe({
          mainStep: () => {
            world.viewZoom = settingsRef.current.zoom;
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
      releaseCapture?.();
      releaseFlashes?.();
      releaseCameraLag?.();
      unsubscribe?.();
      unsubscribeScale?.();
      input?.dispose();
      world.onCameraMove = () => {};
      if (renderer?.app.renderer) renderer.destroy();
    };
  }, [world, pack, audio, stage, renderScale]);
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
