import { WinScreenState } from '../core/win-screen';
import type { StageRuntime } from './stage-runtime';

export type WinAction = 'continue' | 'menu';

/** Attached under World before Setup draws Main; never changes Main to mode4. */
export class WinScreen {
  readonly motion = new WinScreenState();
  private observers = new Set<() => void>();
  private unsubscribe: () => void;
  private disposed = false;

  constructor(
    readonly stage: StageRuntime,
    private readonly onAction: (action: WinAction) => void,
  ) {
    // The live game view stays under the panel; the panel's dim follows `motion.progress`.
    this.unsubscribe = stage.subscribe({
      step: () => this.motion.advance(),
      draw: () => {
        for (const observer of this.observers) observer();
      },
    });
  }

  get foregroundRaised() {
    return this.motion.age >= 40;
  }
  get active() {
    return !this.disposed;
  }
  observe(observer: () => void) {
    this.observers.add(observer);
    observer();
    return () => {
      this.observers.delete(observer);
    };
  }
  complete(action: WinAction) {
    if (this.disposed) return;
    this.dispose(); // Mouse-up deactivates before invoking the World callback; no reversal.
    this.onAction(action);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe();
    this.observers.clear();
  }
}
