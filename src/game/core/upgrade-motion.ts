import { displayAlpha } from './display-values';

export type UpgradeChild = 'creator' | 'viewer';
export type UpgradeMenuCommand =
  | { type: 'update-viewer' }
  | { type: 'attach-bottom-handlers' }
  | { type: 'write-foreground-alpha'; value: number; alpha: number }
  | { type: 'finish' };

/** The last value of `UpgradeMenuMotion.counter` while the menu opens. */
export const UPGRADE_PROGRESS_LAST = 39;

/** The upgrade menu run owns a retained menu clock, independently of its child screen.
 * Actual offer/listener readiness belongs to its caller.
 */
export class UpgradeMenuMotion {
  /** Counts 0 to 39 while the menu opens and back down to -1 while it closes; it gates the end. */
  counter = 0;
  /** Signed alpha getter, not CSS-clamped paint opacity. */
  foregroundAlpha = 1;
  bottomHandlersAttached = false;
  closing = false;
  finished = false;
  child: UpgradeChild | null = null;

  /** Loaded offers are clickable before the separate bottom buttons are enabled. */
  get cardInputEnabled() {
    return !this.finished && !this.closing && this.child === null;
  }

  /** Closing the viewer removes card listeners, but never removes the bottom listeners. */
  get bottomInputEnabled() {
    return !this.finished && this.bottomHandlersAttached && this.child === null;
  }

  /** Call only after the synchronous selection/avatar work succeeds. */
  beginClosing() {
    if (!this.cardInputEnabled) return false;
    this.closing = true;
    return true;
  }

  showChild(child: UpgradeChild) {
    if (this.finished) return false;
    this.child = child;
    return true;
  }

  /** A repeat live-class request reuses initialized offers and does not restart this presentation. */
  returnToOffers() {
    if (this.finished) return false;
    this.child = null;
    return true;
  }

  /** `counter` as a fraction of its range, 0 to 1: how far the dim behind the menu has come in. */
  get progressFraction() {
    return Math.min(1, Math.max(0, this.counter / UPGRADE_PROGRESS_LAST));
  }

  /** Ordered commands describe the menu's own steps without owning a DOM or a world. */
  advance(): UpgradeMenuCommand[] {
    if (this.finished) return [];
    const commands: UpgradeMenuCommand[] = [];
    if (this.child === 'viewer') commands.push({ type: 'update-viewer' });
    if (this.closing) {
      if (this.counter < 0) {
        this.finished = true;
        this.child = null;
        commands.push({ type: 'finish' });
        return commands;
      }
      this.counter--;
      const value = this.foregroundAlpha - 0.025;
      this.foregroundAlpha = displayAlpha(value);
      commands.push({ type: 'write-foreground-alpha', value, alpha: this.foregroundAlpha });
      return commands;
    }
    if (this.counter === 38) {
      this.bottomHandlersAttached = true;
      commands.push({ type: 'attach-bottom-handlers' });
    }
    if (this.counter < UPGRADE_PROGRESS_LAST) this.counter++;
    return commands;
  }
}
