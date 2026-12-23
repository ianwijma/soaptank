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
import { livePictures } from './photoreal-pictures-live';
import { upgradeCardScale, upgradePrewarm } from './upgrade-prewarm';
import { photorealPicturesWantedNow } from '@/game/services/photoreal-store';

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
      renderer: import('@/game/render/pixi-renderer').GameRenderer | undefined,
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
      renderer = new GameRenderer(pack, true);
      renderer.holdBehindScreens = true;
      // Photoreal is the New look (decision 267): wanted when the look is New and it has not failed
      // in this tab; `?photoreal=1` is the test mode (New look only, readout). Else the renderer is as before.
      const photorealMode = photorealSwitch().mode;
      renderer.photoreal = photorealWanted(
        photorealMode,
        settingsRef.current.look,
        photorealFailed(),
      );
      renderer.photorealTest = photorealMode === 'test';
      renderer.photorealFilm = photorealSwitch().film;
      renderer.onPhotorealFailed = markPhotorealFailed;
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
        // The HUD takes the layout of the new view in this very draw (a held picture is built
        // again for it), so no frame shows the old layout in the new window.
        const placed = layoutForRef.current?.(next);
        if (placed) drawing.setHudLayout(placed);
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
        // What the preview developer tools may read of this renderer (closures only).
        setRenderProbe({
          canvas: drawing.app.canvas,
          renderer: drawing.app.renderer as unknown as TextureHost,
          gl: (drawing.app.renderer as unknown as { gl?: WebGLRenderingContext }).gl ?? null,
          resolution: () => drawing.app.renderer.resolution ?? null,
          efficient: () => settingsRef.current.efficient,
        });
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
            area: () => drawing.app.canvas,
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
        renderer.setHudLayout(layoutRef.current);
        // Photoreal switch on: the canvas, the readout and (in the shell) the HUD stay hidden, and the
        // stage's background keeps what the menu had, while the world is drawn unseen (and not
        // stepped) until the photoreal look can be the first frame. So the player sees the menu, then
        // photoreal; never the normal look. Off: returns at once.
        if (renderer.photoreal) await renderer.awaitPhotoreal(world, settingsRef.current);
        if (cancelled) return;
        world.onCameraMove = (x, y) => stage.background.move(x, y);
        const still = stage.cameraLag;
        const slow = new SlowMotion();
        stage.cameraLag = (alpha) => drawing.cameraLag(world, slow.blend(alpha));
        const stillLight = stage.backgroundLight;
        // `alpha` is ignored: the HUD reads the same latest-step light (see `StageRuntime`).
        stage.backgroundLight = () => fieldLight(world);
        releaseCameraLag = () => {
          stage.cameraLag = still;
          stage.backgroundLight = stillLight;
        };
        host.current.focus({ preventScroll: true });
        renderer.draw(world, settingsRef.current);
        ready = true;
        const painted = stage.flashesHeld;
        stage.flashesHeld = () => screenHoldsFlashes(world.mode);
        const presented = stage.presentPicture;
        const present = () => drawing.present();
        stage.presentPicture = present;
        releaseFlashes = () => {
          stage.flashesHeld = painted;
          if (stage.presentPicture === present) stage.presentPicture = presented;
        };
        readyRef.current?.();
        let lastRevision = -1,
          shown = false;
        // The coming upgrade cards' pictures, drawn as the growth bar fills up.
        const prewarm = upgradePrewarm(livePictures, photorealPicturesWantedNow, () =>
          upgradeCardScale(renderScale?.current.cssScale ?? 1),
        );
        unsubscribe = stage.subscribe({
          mainStep: () => {
            // While the picture is lost the world gets no frame, so nobody is played against
            // unseen; it goes on by itself once the picture is drawn again. No pause command: that
            // would open the pause menu, which stays until the player closes it.
            if (drawing.pictureLost) return;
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
              prewarm(world);
              // Real simulation steps only: a tick the pace skips, or an artwork-only frame, is not one.
              if (DEV_TOOLS_ENABLED) getPerfMonitor().step(performance.now());
            }
            // Every frame of the world, a step or an artwork-only one: a world that holds still
            // then has the same placement before and after, so any alpha draws it still.
            renderer!.frame(world);
            audio?.playEvents(world.drainEvents(), settingsRef.current);
          },
          draw: (alpha) => {
            renderer!.setHudLayout(layoutRef.current);
            renderer!.captionsHidden = hideCaptionsRef.current;
            renderer!.avatarHidden = hideAvatarRef.current;
            renderer!.draw(world, settingsRef.current, slow.blend(alpha));
            // The first draw after the start flash began: the held picture is shown in the very
            // frame the flash first paints, so no sharp frame comes before the flash.
            if (!shown) {
              shown = true;
              renderer!.showPhotoreal();
              shownRef.current?.();
            }
            // No touch controls while a screen is up over the run: nothing there is to be driven.
            const touching =
              upgradeOpenRef.current?.() || screenOverRun(world.mode) ? null : input!.sticks();
            if (sticks.current) paintTouchSticks(sticks.current, touching);
            reportStick(!!(touching?.move || touching?.aim));
            const captions = renderer!.captionsShown ? 'shown' : 'hidden';
            if (host.current && host.current.dataset.captions !== captions)
              host.current.dataset.captions = captions;
            const avatar = renderer!.avatarShown ? 'shown' : 'hidden';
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
      if (renderer?.app.renderer) {
        if (getRenderProbe()?.canvas === renderer.app.canvas) setRenderProbe(null);
        renderer.destroy();
      }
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
