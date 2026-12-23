'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import {
  DEFAULT_HUD_LAYOUT,
  hudLayout,
  stageInsets,
  type HudLayout,
  type HudLayoutKind,
  type Insets,
} from '@/game/core/hud-layout';
import { secondaryRate } from '@/game/core/hud';
import type { Settings } from '@/game/core/types';
import { toggleLargeMap, type MapMode } from '@/game/core/minimap';
import { viewGeometry, type ViewGeometry, type WindowView } from '@/game/core/view-geometry';
import { fieldLight } from '@/game/render/world-light-source';
import { drawnShake } from '@/game/render/drawn-shake';
import { screenHoldsFlashes } from '@/game/render/held-picture';
import { GameInput } from '@/game/services/game-input';
import { GamePicture } from '@/game/services/game-picture';
import { livePictures } from './photoreal-pictures-live';
import { GamepadDevice } from '@/game/services/gamepad-device';
import { photorealWanted } from '@/game/core/photoreal-switch';
import {
  markPhotorealFailed,
  photorealFailed,
  photorealSwitch,
} from '@/game/services/photoreal-store';
import { coveredByDialog } from '@/game/services/keyboard-mouse-device';
import { SlowMotion, type Pace } from '@/game/services/slow-motion';
import type { World } from '@/game/simulation/world';
import type { AudioManager } from '@/game/services/audio';
import type { StageRuntime } from '@/game/services/stage-runtime';
import type { RenderScaleSource } from '@/game/services/render-scale';
import { getPerfMonitor, type TextureHost } from '@/game/services/perf-monitor';
import { DEV_TOOLS_ENABLED } from './dev-tools/enabled';
import { getRenderProbe, setRenderProbe } from '@/game/services/render-probe';
import type { WindowViewSource } from '@/game/services/window-view';
import { paintTouchSticks, TouchSticksLayer } from './touch-sticks';

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The modes in which a panel stands over the run. */
const screenOverRun = (mode: World['mode']) =>
  mode === 'paused' || mode === 'secondary-help' || mode === 'upgrade' || mode === 'won';

/**
 * The one place that chooses the HUD layout of the running game, for the renderer and the DOM
 * overlays alike: the real view of the window, the device kind (`phone` as the stylesheet's
 * `--draw-size` media query decides it, see `isPhone`), the safe-area insets (CSS pixels, turned
 * into stage pixels with the view's draw size) and the weapon panel's height
 * (`firePanelHeight` of the player's tank). The shell calls it again whenever one of them changes.
 */
export function shownHudLayout(
  view: ViewGeometry & { readonly drawSize: number },
  kind: HudLayoutKind,
  weaponPanelHeight: number,
  insetsCss: Partial<Insets> = {},
  devTools = false,
): HudLayout {
  return hudLayout(view, kind, weaponPanelHeight, stageInsets(insetsCss, view.drawSize), devTools);
}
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
  onShown,
  onHold,
  isUpgradeOpen,
  closePause,
  layout = DEFAULT_HUD_LAYOUT,
  layoutFor,
  hideCaptions = false,
  hideAvatar = false,
  pace: chosenPace = 1,
  insets = NO_INSETS,
  onStickHeld,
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
  /**
   * The first picture is on screen: the stage's first draw after `onReady`, in which (switch on) the
   * held canvas and readout are shown, together with the start flash `onReady` began.
   */
  onShown?: () => void;
  /** The picture broke and the run is held while it is repaired (decision 281). */
  onHold?: () => void;
  isUpgradeOpen?: () => boolean;
  /** Closes the pause menu, for the gamepad's pause button. */
  closePause?: () => void;
  /** Where the HUD goes; the same value the DOM overlays get. */
  layout?: HudLayout;
  /**
   * The layout for a view the window has just taken: the viewport draws at once on a new view, and
   * the layout state has not caught up by then. Without it the layout above counts.
   */
  layoutFor?: (view: WindowView) => HudLayout;
  /** Leave the fields' faint lettering out of the picture, so that it is not behind a panel. */
  hideCaptions?: boolean;
  /** The same for the player's tank, which the renderer leaves out on an upright phone only. */
  hideAvatar?: boolean;
  /** Step the world less often (`SlowMotion`); the rules themselves are unchanged. */
  pace?: Pace;
  /** The safe-area insets in CSS pixels: the touch controls keep inside them. */
  insets?: Insets;
  /** A touch stick is drawn from now on, or none is any more. */
  onStickHeld?: (held: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    sticks = useRef<SVGSVGElement>(null),
    settingsRef = useRef(settings),
    hideCaptionsRef = useRef(hideCaptions),
    hideAvatarRef = useRef(hideAvatar),
    paceRef = useRef(chosenPace),
    layoutRef = useRef(layout),
    layoutForRef = useRef(layoutFor),
    changeRef = useRef(onChange),
    readyRef = useRef(onReady),
    shownRef = useRef(onShown),
    holdRef = useRef(onHold),
    upgradeOpenRef = useRef(isUpgradeOpen),
    closePauseRef = useRef(closePause),
    insetsRef = useRef(insets),
    stickHeldRef = useRef(onStickHeld),
    [error, setError] = useState('');
  useLayoutEffect(() => {
    insetsRef.current = insets;
  }, [insets]);
  useLayoutEffect(() => {
    stickHeldRef.current = onStickHeld;
  }, [onStickHeld]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useLayoutEffect(() => {
    hideCaptionsRef.current = hideCaptions;
    hideAvatarRef.current = hideAvatar;
  }, [hideCaptions, hideAvatar]);
  useLayoutEffect(() => {
    paceRef.current = chosenPace;
  }, [chosenPace]);
  useLayoutEffect(() => {
    layoutRef.current = layout;
    layoutForRef.current = layoutFor;
  }, [layout, layoutFor]);
  useEffect(() => {
    changeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    readyRef.current = onReady;
  }, [onReady]);
  useEffect(() => {
    shownRef.current = onShown;
  }, [onShown]);
  useEffect(() => {
    holdRef.current = onHold;
  }, [onHold]);
  useLayoutEffect(() => {
    upgradeOpenRef.current = isUpgradeOpen;
  }, [isUpgradeOpen]);
  useLayoutEffect(() => {
    closePauseRef.current = closePause;
  }, [closePause]);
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
      // The renderer, which a repair replaces: nothing here may hold on to one of them.
      picture: GamePicture<import('@/game/render/pixi-renderer').GameRenderer> | undefined,
      input: GameInput | undefined,
      stickHeld = false;
    const reportStick = (held: boolean) => {
      if (held === stickHeld) return;
      stickHeld = held;
      stickHeldRef.current?.(held);
    };
    async function start() {
      const { GameRenderer } = await import('@/game/render/pixi-renderer');
      if (cancelled || !host.current) return;
      const create = () => {
        const renderer = new GameRenderer(pack, true);
        // Photoreal is the New look (decision 267): wanted when the look is New and it has not
        // failed in this tab; `?photoreal=1` is the test mode (New look only, readout). Else the
        // renderer is as before.
        const photorealMode = photorealSwitch().mode;
        renderer.photoreal = photorealWanted(
          photorealMode,
          settingsRef.current.look,
          photorealFailed(),
        );
        renderer.photorealTest = photorealMode === 'test';
        renderer.photorealFilm = photorealSwitch().film;
        renderer.onPhotorealFailed = markPhotorealFailed;
        return renderer;
      };
      const game = new GamePicture({
        create,
        host: host.current,
        world,
        settings: () => settingsRef.current,
        menuOpen: () => upgradeOpenRef.current?.() ?? false,
        // What the preview developer tools may read of this renderer (closures only).
        attached: (renderer) =>
          setRenderProbe({
            canvas: renderer.app.canvas,
            renderer: renderer.app.renderer as unknown as TextureHost,
            gl: (renderer.app.renderer as unknown as { gl?: WebGLRenderingContext }).gl ?? null,
            resolution: () => renderer.app.renderer.resolution ?? null,
            efficient: () => settingsRef.current.efficient,
          }),
        detached: (renderer) => {
          if (renderer.app.renderer && getRenderProbe()?.canvas === renderer.app.canvas)
            setRenderProbe(null);
        },
        block: () => livePictures.block(),
        settled: () => livePictures.settled(),
        onHold: () => {
          input?.clear();
          holdRef.current?.();
        },
      });
      picture = game;
      const fallbackView = viewGeometry(),
        currentView = () => views?.current ?? fallbackView;
      game.setView(currentView());
      world.viewArea = currentView().visible;
      let ready = false;
      // A change of window or screen: the canvas takes the new size and the picture is drawn at
      // once, so no frame shows the old picture at the new size.
      unsubscribeView = views?.subscribe((next) => {
        game.setView(next);
        world.viewArea = next.visible;
        // The HUD takes the layout of the new view in this very draw (a held picture is built
        // again for it), so no frame shows the old layout in the new window.
        const placed = layoutForRef.current?.(next);
        if (placed) game.setHudLayout(placed);
        if (ready) game.draw();
      });
      try {
        if (renderScale) {
          game.setRenderScale(renderScale.current);
          unsubscribeScale = renderScale.subscribe((scale) => game.setRenderScale(scale));
        }
        if (!(await game.open()) || cancelled) return;
        // What the map action closes the large map to.
        let mapBefore: MapMode = 1;
        const surface = host.current;
        input = new GameInput(
          surface,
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
          {
            view: currentView,
            // Between two renderers there is no canvas; the box stands in the same place.
            area: () => game.renderer?.app.canvas ?? surface,
            devices: [
              (emit) =>
                new GamepadDevice(emit, {
                  blocked: () => coveredByDialog(surface),
                  closePause: () => closePauseRef.current?.(),
                }),
            ],
            insets: () => insetsRef.current,
            // The touch button is only there while the player's tank has a secondary weapon.
            secondary: () => secondaryRate(world.player) > 0,
            onMap: () => {
              const next = toggleLargeMap(world.mapMode, mapBefore);
              mapBefore = next.before;
              for (let i = 0; i < next.cycles; i++) world.command({ type: 'cycle-map' });
              changeRef.current();
            },
            // For aim assist, read only: the living enemies of the player's field, as seen from
            // the tank. Between steps both are in the field's own pixels, like the aim.
            enemies: () =>
              world.currentWrapper.enemies.flatMap((enemy) =>
                enemy.dead ? [] : [{ x: enemy.x - world.player.x, y: enemy.y - world.player.y }],
              ),
          },
        );
        game.setHudLayout(layoutRef.current);
        // Photoreal switch on: the canvas, the readout and (in the shell) the HUD stay hidden, and the
        // stage's background keeps what the menu had, while the world is drawn unseen (and not
        // stepped) until the photoreal look can be the first frame. So the player sees the menu, then
        // photoreal; never the normal look. Off: returns at once.
        await game.awaitFirst();
        if (cancelled) return;
        world.onCameraMove = (x, y) => stage.background.move(x, y);
        const still = stage.cameraLag;
        const slow = new SlowMotion();
        stage.cameraLag = (alpha) => game.cameraLag(slow.blend(alpha));
        const stillLight = stage.backgroundLight;
        // `alpha` is ignored: the HUD reads the same latest-step light (see `StageRuntime`).
        stage.backgroundLight = () => fieldLight(world);
        releaseCameraLag = () => {
          stage.cameraLag = still;
          stage.backgroundLight = stillLight;
        };
        host.current.focus({ preventScroll: true });
        game.run();
        ready = true;
        const painted = stage.flashesHeld;
        stage.flashesHeld = () => screenHoldsFlashes(world.mode);
        const presented = stage.presentPicture;
        const present = () => game.present();
        stage.presentPicture = present;
        releaseFlashes = () => {
          stage.flashesHeld = painted;
          if (stage.presentPicture === present) stage.presentPicture = presented;
        };
        readyRef.current?.();
        let lastRevision = -1,
          shown = false;
        unsubscribe = stage.subscribe({
          mainStep: () => {
            // While the picture is lost or being repaired the world gets no frame, so nobody is
            // played against unseen; it goes on by itself once the picture is whole again. No pause
            // command: that would open the pause menu, which stays until the player closes it.
            if (game.held) return;
            // A step slow motion leaves out: only the pad's pause button is still read.
            if (!slow.tick(paceRef.current)) {
              input!.watch();
              return;
            }
            world.viewZoom = 1;
            world.viewArea = currentView().visible;
            // Choose once at entry: a newly born menu does not interrupt this world's run.
            if (upgradeOpenRef.current?.()) {
              input!.watch();
              world.artworkFrame();
            } else {
              world.step(input!.frame());
              // Real simulation steps only: a tick the pace skips, or an artwork-only frame, is not one.
              if (DEV_TOOLS_ENABLED) getPerfMonitor().step(performance.now());
            }
            // Every frame of the world, a step or an artwork-only one: a world that holds still
            // then has the same placement before and after, so any alpha draws it still.
            game.frame();
            audio?.playEvents(world.drainEvents(), settingsRef.current);
          },
          draw: (alpha) => {
            game.setHudLayout(layoutRef.current);
            game.captionsHidden = hideCaptionsRef.current;
            game.avatarHidden = hideAvatarRef.current;
            game.draw(slow.blend(alpha));
            // The first draw after the start flash began: the held picture is shown in the very
            // frame the flash first paints, so no sharp frame comes before the flash.
            if (!shown) {
              shown = true;
              game.show();
              shownRef.current?.();
            }
            // No touch controls while a screen is up over the run: nothing there is to be driven.
            const touching =
              upgradeOpenRef.current?.() || screenOverRun(world.mode) ? null : input!.sticks();
            if (sticks.current) paintTouchSticks(sticks.current, touching);
            reportStick(!!(touching?.move || touching?.aim));
            // Without a renderer the picture shown is the old one: its marks stay.
            if (!game.renderer) return;
            const captions = game.captionsShown ? 'shown' : 'hidden';
            if (host.current && host.current.dataset.captions !== captions)
              host.current.dataset.captions = captions;
            const avatar = game.avatarShown ? 'shown' : 'hidden';
            if (host.current && host.current.dataset.avatar !== avatar)
              host.current.dataset.avatar = avatar;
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
      reportStick(false);
      world.onCameraMove = () => {};
      picture?.destroy();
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
      <TouchSticksLayer ref={sticks} />
    </div>
  );
}
