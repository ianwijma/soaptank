import type { Vec } from '../core/types';
// eslint-disable-next-line no-restricted-imports -- Known exception: a constant (NO_SHAKE) lives in render; moving it is a separate change.
import { NO_SHAKE } from '../render/drawn-shake';
import { MainEffects } from '../simulation/main-effects';
import { StageCapture } from './stage-capture';
import { MainBackground } from '../core/main-background';
import { STEPS_PER_SECOND } from '../core/constants';

interface StageListener {
  elapsed?: (milliseconds: number) => void;
  beforeStep?: () => void;
  /** The selected menu/world branch of Main's run, before the background recipients. */
  mainStep?: () => void;
  step?: () => void;
  draw?: () => void;
}

/** One browser stage clock, including menus and a paused/absent game world. */
export class StageRuntime {
  constructor(readonly effects = new MainEffects()) {
    effects.hosted = true;
  }
  /** Where to draw the stage. The viewport supplies it while a run is on screen. */
  shakeOffset: () => Readonly<Vec> = () => NO_SHAKE;
  /** Drawing only: it draws its own numbers, never the rules'. */
  readonly background = new MainBackground();
  readonly capture = new StageCapture();
  private accumulator = 0;
  private listeners = new Set<StageListener>();
  subscribe(listener: StageListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  advance(milliseconds: number) {
    const elapsed = Math.max(0, milliseconds);
    for (const listener of this.listeners) listener.elapsed?.(elapsed);
    this.accumulator += Math.min(elapsed, 100);
    const step = 1000 / STEPS_PER_SECOND;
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
      this.background.advance();
      // Later-created child menus run after the retained background recipients.
      for (const listener of frameListeners) if (this.listeners.has(listener)) listener.step?.();
      this.accumulator = Math.max(0, this.accumulator - step);
    }
    // Render currently attached views, including those created during the last step.
    for (const listener of this.listeners) listener.draw?.();
  }
}
