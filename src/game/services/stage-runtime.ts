import type { Look, Vec } from '../core/types';
import { fieldLight } from '../render/world-light-source';
import { NO_SHAKE } from '../render/drawn-shake';
import { MainEffects } from '../simulation/main-effects';
import { MainBackground } from '../core/main-background';
import { DEFAULT_SETTINGS, STEPS_PER_SECOND } from '../core/constants';

interface StageListener {
  elapsed?: (milliseconds: number) => void;
  beforeStep?: () => void;
  /** The selected menu/world branch of Main's run, before the background recipients. */
  mainStep?: () => void;
  step?: () => void;
  /**
   * `alpha` in [0, 1): the fraction of a step that has passed since the latest step. A renderer
   * draws the blend from the previous step's state to the latest step's state at `alpha`, and
   * never guesses past the latest step.
   */
  draw?: (alpha: number) => void;
  /** Like `draw`, for the background: not called while the run is held. */
  backdrop?: (alpha: number) => void;
}

const STEP_MILLISECONDS = 1000 / STEPS_PER_SECOND;

/** One browser stage clock, including menus and a paused/absent game world. */
export class StageRuntime {
  constructor(readonly effects = new MainEffects()) {
    effects.hosted = true;
  }
  /** Where to draw the stage. The viewport supplies it while a run is on screen. */
  shakeOffset: () => Readonly<Vec> = () => NO_SHAKE;
  /**
   * True while the game's held picture carries the flashes itself, so the stage does not paint
   * them again on top. The viewport supplies it while a run is on screen.
   */
  flashesHeld: () => boolean = () => false;
  /**
   * True while the run is held (repair, crash pop-up, not yet continued): the background then
   * stands still with it. The stage's flashes still run out. The viewport supplies it once a run
   * has its first picture; a start and a normal pause are no hold.
   */
  held: () => boolean = () => false;
  /**
   * How far a draw at `alpha` holds the camera behind its latest place, for the background's
   * smooth motion. The viewport supplies it while a run is on screen.
   */
  cameraLag: (alpha: number) => Readonly<Vec> = () => NO_SHAKE;
  /**
   * The world light the background is drawn at (`fieldLight`): no field (menus, arena) is
   * `NO_FIELD_LIGHT`. The viewport supplies it while a run is on screen. `alpha` is ignored on
   * purpose: the light reads the latest step through `fieldLight`, the same value the HUD uses, so
   * background and HUD never disagree; one step's change of light is far below the 0.01 repaint step.
   */
  backgroundLight: (alpha: number) => number = () => fieldLight(null);
  /**
   * The look the stage is drawn in. The shell supplies it from the settings; without a shell it is
   * the default settings' look (the new look, or the fixtures page's `look=`).
   */
  look: () => Look = () => DEFAULT_SETTINGS.look;
  /**
   * Renders the game's picture again as it stands, so its canvas can be read in this same task (a
   * WebGL canvas keeps no picture once it is shown): behind pause that is the picture held at the
   * moment of pausing (docs/feedback-plan.md, section 7). The viewport supplies it while a run is
   * on screen; otherwise there is no game picture and nothing to do. False: the game's canvas is
   * on screen but holds no picture (its graphics context is lost), so it must not be captured.
   */
  presentPicture: () => boolean = () => true;
  /** Drawing only: it draws its own numbers, never the rules'. */
  readonly background = new MainBackground();
  private accumulator = 0;
  private listeners = new Set<StageListener>();
  /**
   * True while a rule step (or `artworkFrame`) runs. It stays true when that one threw: the world
   * may then be half changed.
   */
  inRule = false;
  rule(step: () => void) {
    this.inRule = true;
    step();
    this.inRule = false;
  }
  subscribe(listener: StageListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  /**
   * The fraction of a step that has passed since the latest step, in [0, 1): the time left over
   * after the due steps, divided by the step duration. A renderer draws the blend from the
   * previous step's state to the latest step's state at this value, and never guesses past the
   * latest step. The clock itself always steps; while a world holds still (paused, menu) its
   * positions do not change, so any alpha shows a still picture, and `advance(0)` keeps the
   * last value.
   */
  get alpha() {
    return Math.min(Math.max(this.accumulator / STEP_MILLISECONDS, 0), 1 - Number.EPSILON);
  }
  /**
   * Runs the steps due after `milliseconds` (at most 100 ms of them) and, when `draw` is true,
   * calls every listener's `draw(alpha)`. Steps and `elapsed` run on every call; only the draw
   * can be skipped, which the browser loop does to hold the picture to its frame rate limit.
   */
  advance(milliseconds: number, draw = true) {
    const elapsed = Math.max(0, milliseconds);
    for (const listener of this.listeners) listener.elapsed?.(elapsed);
    this.accumulator += Math.min(elapsed, 100);
    const step = STEP_MILLISECONDS;
    while (this.accumulator + 1e-8 >= step) {
      // The broadcast fixes its recipient range before any listener runs.
      // New views can draw now, but begin frame callbacks in the next cohort.
      const frameListeners = [...this.listeners];
      // Main registers the effects run before its own run: existing effects age first.
      this.effects.tick();
      for (const listener of frameListeners)
        if (this.listeners.has(listener)) listener.beforeStep?.();
      for (const listener of frameListeners)
        if (this.listeners.has(listener)) listener.mainStep?.();
      // Apply camera shifts after Main/world updates in the shared clock.
      if (!this.held()) this.background.advance();
      // Later-created child menus run after the retained background recipients.
      for (const listener of frameListeners) if (this.listeners.has(listener)) listener.step?.();
      this.accumulator = Math.max(0, this.accumulator - step);
    }
    // Render currently attached views, including those created during the last step.
    if (!draw) return;
    const alpha = this.alpha;
    for (const listener of this.listeners) {
      listener.draw?.(alpha);
      if (listener.backdrop && !this.held()) listener.backdrop(alpha);
    }
  }
}
