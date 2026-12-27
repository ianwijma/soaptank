'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LoadingReportFacts } from '@/game/core/loading-report';
import { crashStore } from '@/game/services/crash';
import { deviceRead, startFailureMark } from '@/game/services/start-failure';
import { RunStartScreen, type RunStart } from './run-start-screen';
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
import { importGameRenderer } from '@/game/render/look';
import type { HudHidden, StageRenderer } from '@/game/render/picture-renderer';
import { blockKit } from './kit/skins';
import { livePictures } from './photoreal-pictures-live';
import { GamepadDevice } from '@/game/services/gamepad-device';
import { photorealSwitch } from '@/game/services/photoreal-store';
import { coveredByCrash, coveredByDialog } from '@/game/services/keyboard-mouse-device';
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
/** "Try again" stays busy at least this long (ms). */
const TRY_AGAIN_MIN_MS = 500;

/** The modes in which a panel stands over the run. */
const screenOverRun = (mode: World['mode']) =>
  mode === 'paused' || mode === 'secondary-help' || mode === 'upgrade' || mode === 'won';

/**
 * The one place that chooses the HUD layout of the running game, for the renderer and the DOM
 * overlays alike: the real view of the window, the device kind (`phone` as the stylesheet's
 * `--draw-size` media query decides it, see `isPhone`), the safe-area insets (CSS pixels, turned
 * into stage pixels with the view's draw size) and the weapon panel's rows
 * (`weaponRowCount` of the player's tank). The shell calls it again whenever one of them changes.
 */
export function shownHudLayout(
  view: ViewGeometry & { readonly drawSize: number },
  kind: HudLayoutKind,
  weaponRows: number,
  insetsCss: Partial<Insets> = {},
  devTools = false,
): HudLayout {
  return hudLayout(view, kind, weaponRows, stageInsets(insetsCss, view.drawSize), devTools);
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
  startsIn,
  onHold,
  onReport,
  isUpgradeOpen,
  closePause,
  layout = DEFAULT_HUD_LAYOUT,
  layoutFor,
  hideCaptions = false,
  hideAvatar = false,
  hideHud = 'none',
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
  /** Milliseconds the first picture has to wait for what still covers it: the flight from home. */
  startsIn?: () => number;
  /** The picture broke and the run is held while it is repaired (decision 281). */
  onHold?: () => void;
  /** "Report a problem" was pressed on a run that will not start: the form is the shell's. */
  onReport?: (facts: LoadingReportFacts) => void;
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
  /** The same for the player's tank, while the picture is held. */
  hideAvatar?: boolean;
  /** The same for the minimap, or for all of the canvas HUD, while the picture is held. */
  hideHud?: HudHidden;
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
    hideHudRef = useRef(hideHud),
    paceRef = useRef(chosenPace),
    layoutRef = useRef(layout),
    layoutForRef = useRef(layoutFor),
    changeRef = useRef(onChange),
    readyRef = useRef(onReady),
    shownRef = useRef(onShown),
    restRef = useRef(startsIn),
    holdRef = useRef(onHold),
    upgradeOpenRef = useRef(isUpgradeOpen),
    closePauseRef = useRef(closePause),
    insetsRef = useRef(insets),
    stickHeldRef = useRef(onStickHeld),
    // Set while the run has no first picture yet.
    [starting, setStarting] = useState<RunStart | null>(null),
    // A start that could not even make the picture is run again by making all of this anew.
    [attempt, setAttempt] = useState(0),
    pictureRef = useRef<{ retry(): void; progress(): number }>(null),
    progress = useCallback(() => pictureRef.current?.progress() ?? 0, []);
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
    hideHudRef.current = hideHud;
  }, [hideCaptions, hideAvatar, hideHud]);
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
    restRef.current = startsIn;
  }, [onShown, startsIn]);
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
      picture: GamePicture<StageRenderer> | undefined,
      input: GameInput | undefined,
      stickHeld = false,
      // "Try again": when it was pressed, and the failures on this screen.
      pressedAt: number | undefined,
      failures = 0,
      busyTimer: ReturnType<typeof setTimeout> | undefined,
      restTimer: ReturnType<typeof setTimeout> | undefined,
      // The crash pop-up's hold, and what it may ask of this picture.
      release: (() => void) | undefined,
      uncrash: (() => void) | undefined;
    const letRunGo = () => {
      release?.();
      release = undefined;
    };
    const cannotStart = (error: unknown) => {
      const show = () => {
        pressedAt = undefined;
        const retried = startFailureMark.recordFailure('run');
        setStarting({ failure: { error, retried, count: ++failures }, busy: false });
      };
      // Busy for a moment, so that a quick second failure is seen as a new try.
      const rest = pressedAt === undefined ? 0 : pressedAt + TRY_AGAIN_MIN_MS - performance.now();
      busyTimer = setTimeout(show, Math.max(0, rest));
    };
    const reportStick = (held: boolean) => {
      if (held === stickHeld) return;
      stickHeld = held;
      stickHeldRef.current?.(held);
    };
    async function start() {
      // A new try after a failure keeps its "cannot start" screen until it is decided.
      setStarting((now) => (now?.failure ? { ...now, busy: true } : { busy: false }));
      const GameRenderer = await importGameRenderer();
      if (cancelled || !host.current) return;
      const create = () => {
        const renderer = new GameRenderer(pack, true);
        // `?photoreal=1` is the test mode (readout).
        renderer.photorealTest = photorealSwitch().mode === 'test';
        return renderer;
      };
      // What the first picture turns on; set below, run by `onStarted`.
      let begin = () => {},
        late: (() => void) | undefined;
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
        block: () => {
          const others = [livePictures.block(), blockKit()];
          return () => others.forEach((goOn) => goOn());
        },
        onHold: () => {
          input?.hold();
          livePictures.gameBroke();
          holdRef.current?.();
          crashStore.broke();
        },
        // Held from this very moment on, so that not one step slips in between "the picture is
        // whole" and the pop-up saying so. "Continue" lets it go.
        onCrash: () => {
          release ??= game.keepHold();
          crashStore.report({ kind: 'repair', error: game.lastFailure, goOn: letRunGo });
        },
        onHealthy: () => {
          livePictures.gameHealthy();
          crashStore.healthy();
          late?.();
        },
        onStarted: () => {
          const rest = restRef.current?.() ?? 0;
          if (!rest) return begin();
          // Whole, but not to be seen yet: no step is played until it is.
          const goOn = game.keepHold();
          restTimer = setTimeout(() => {
            goOn();
            // Broken meanwhile: it begins once it is whole again.
            if (game.held) late = () => ((late = undefined), begin());
            else begin();
          }, rest);
        },
        onCannotStart: cannotStart,
      });
      picture = game;
      uncrash = crashStore.viewport({
        freeze: () => game.freeze(),
        repairLog: () => game.log,
        chip: () => deviceRead.facts?.renderer,
      });
      pictureRef.current = {
        retry: () => {
          if (pressedAt !== undefined) return;
          pressedAt = performance.now();
          setStarting((now) => now && { ...now, busy: true });
          game.start();
        },
        progress: () => game.progress(),
      };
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
      if (renderScale) {
        game.setRenderScale(renderScale.current);
        unsubscribeScale = renderScale.subscribe((scale) => game.setRenderScale(scale));
      }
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
                silenced: () => coveredByCrash(surface),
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
      const slow = new SlowMotion();
      let lastRevision = -1,
        shown = false;
      // The first picture: until then the canvas, the readout and (in the shell) the HUD stay
      // hidden, the stage's background keeps what the menu had and the world is not stepped.
      begin = () => {
        startFailureMark.recordSuccess('run');
        setStarting(null);
        world.onCameraMove = (x, y) => stage.background.move(x, y);
        const still = stage.cameraLag;
        stage.cameraLag = (alpha) => game.cameraLag(slow.blend(alpha));
        const stillLight = stage.backgroundLight;
        // `alpha` is ignored: the HUD reads the same latest-step light (see `StageRuntime`).
        stage.backgroundLight = () => fieldLight(world);
        const moving = stage.held;
        stage.held = () => game.held;
        releaseCameraLag = () => {
          stage.held = moving;
          stage.cameraLag = still;
          stage.backgroundLight = stillLight;
        };
        if (!coveredByDialog(surface)) surface.focus({ preventScroll: true });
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
      };
      unsubscribe = stage.subscribe({
        mainStep: () => {
          // While the picture is not there yet, lost or being repaired the world gets no frame, so
          // nobody is played against unseen; it goes on by itself once the picture is whole. No
          // pause command: that would open the pause menu, which stays until the player closes it.
          // Only the pad's pause button still acts, once there has been a picture to pause over.
          if (game.held) {
            input!.watch(ready && !upgradeOpenRef.current?.());
            return;
          }
          // The same in a step slow motion leaves out; the run goes on, so presses are kept for it.
          if (!slow.tick(paceRef.current)) {
            input!.watch(!upgradeOpenRef.current?.(), true);
            return;
          }
          world.viewZoom = 1;
          world.viewArea = currentView().visible;
          // Choose once at entry: a newly born menu does not interrupt this world's run.
          if (upgradeOpenRef.current?.()) {
            input!.watch();
            stage.rule(() => world.artworkFrame());
          } else {
            const frame = input!.frame();
            stage.rule(() => world.step(frame));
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
          game.hudHidden = hideHudRef.current;
          game.draw(slow.blend(alpha));
          // The first draw after the start flash began: the held picture is shown in the very
          // frame the flash first paints, so no sharp frame comes before the flash.
          if (ready && !shown) {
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
      game.start();
    }
    void start().catch((error: unknown) => {
      if (cancelled) return;
      console.warn('the game could not be set up', error);
      // Nothing to start again on: everything is made anew.
      pictureRef.current = { retry: () => setAttempt((n) => n + 1), progress: () => 0 };
      cannotStart(error);
    });
    return () => {
      cancelled = true;
      clearTimeout(busyTimer);
      clearTimeout(restTimer);
      pictureRef.current = null;
      releaseFlashes?.();
      releaseCameraLag?.();
      unsubscribe?.();
      unsubscribeScale?.();
      unsubscribeView?.();
      input?.dispose();
      reportStick(false);
      world.onCameraMove = () => {};
      // A pop-up of this picture's repair goes with it, and lets the run go.
      crashStore.gone();
      uncrash?.();
      letRunGo();
      picture?.destroy();
      // A repair that goes with its game holds the picture maker no longer.
      livePictures.gameHealthy();
    };
  }, [world, pack, audio, stage, renderScale, views, attempt]);
  return (
    <>
      <div
        ref={host}
        className="game-canvas"
        tabIndex={0}
        role="application"
        aria-label="Soap Tank. WASD to move, mouse to aim and fire, Space for secondary weapons, P or Escape to pause."
      >
        <TouchSticksLayer ref={sticks} />
      </div>
      {starting ? (
        <RunStartScreen
          start={starting}
          progress={progress}
          onTryAgain={() => pictureRef.current?.retry()}
          onReport={onReport}
        />
      ) : null}
    </>
  );
}
