import { UpgradeMenuMotion } from '../core/upgrade-motion';
import type { StageRuntime } from './stage-runtime';

/**
 * One browser-owned UpgradeMenu instance survives its creator/viewer children. It owns the menu's
 * clock (`motion`: the opening, the fade out, when the controls take input) and nothing of the
 * tanks shown; those come from the World and are drawn by `UpgradePanel`.
 */
export class UpgradeMenu {
  readonly motion = new UpgradeMenuMotion();
  private observers = new Set<() => void>();
  private unsubscribe: () => void;
  private disposed = false;
  private changes = new Set<() => void>();
  private revision = 0;

  constructor(
    readonly stage: StageRuntime,
    private readonly onComplete: () => void,
  ) {
    this.unsubscribe = stage.subscribe({
      step: () => {
        const commands = this.motion.advance();
        if (commands.some((command) => command.type === 'finish')) this.complete();
      },
      draw: () => {
        for (const observer of this.observers) observer();
      },
    });
  }

  readonly subscribe = (observer: () => void) => {
    this.changes.add(observer);
    return () => {
      this.changes.delete(observer);
    };
  };
  readonly snapshot = () => this.revision;
  private changed() {
    this.revision++;
    for (const observer of this.changes) observer();
  }

  showChild(child: 'creator' | 'viewer') {
    this.motion.showChild(child);
    this.changed();
  }

  returnToOffers() {
    this.motion.returnToOffers();
    this.changed();
  }

  beginClosing() {
    if (!this.motion.beginClosing()) return false;
    this.changed();
    return true;
  }

  observe(observer: () => void) {
    this.observers.add(observer);
    observer();
    return () => {
      this.observers.delete(observer);
    };
  }

  /** Creator/search returns and confirmation No destroy directly, without a card fade. */
  complete() {
    if (this.disposed) return;
    this.dispose();
    this.onComplete();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe();
    this.observers.clear();
    this.changes.clear();
  }
}
