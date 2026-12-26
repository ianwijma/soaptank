import { displayAlpha } from './display-values';

/** The last value of `PauseMotion.progress`. */
export const PAUSE_PROGRESS_LAST = 39;

/** The fades of the pause screen. All values advance in stage frames. */
export class PauseMotion {
  /** `info`: the tank information is over the menu; `covered`: another screen, the settings. */
  phase: 'menu' | 'info' | 'covered' | 'closing' = 'menu';
  age = 0;
  /** Counts 0 to 39 while the pause opens and back down to -1 while it closes; it gates resume. */
  progress = 0;
  /** Everything that lies over the game, but for the dim. */
  layerAlpha = 0;
  /** The menu itself: gone while the tank information or the settings are there. */
  menuAlpha = 1;
  /** The glass behind the tank information, and only behind that. */
  glassAlpha = 0;
  finished = false;
  /** `progress` as a fraction of its range, 0 to 1. */
  get progressFraction() {
    return Math.min(1, Math.max(0, this.progress / PAUSE_PROGRESS_LAST));
  }
  advance() {
    if (this.finished) return;
    this.age++;
    if (this.phase === 'closing') {
      if (this.progress >= 0) this.progress--;
      else {
        this.finished = true;
        return;
      }
      if (this.layerAlpha > 0) this.layerAlpha = displayAlpha(this.layerAlpha - 0.05);
      return;
    }
    if (this.progress < PAUSE_PROGRESS_LAST) this.progress++;
    if (this.phase === 'info') {
      if (this.glassAlpha < 1) this.glassAlpha = displayAlpha(this.glassAlpha + 0.1);
    } else if (this.glassAlpha > 0) this.glassAlpha = displayAlpha(this.glassAlpha - 0.1);
    if (this.phase === 'menu') {
      if (this.layerAlpha < 1) this.layerAlpha = displayAlpha(this.layerAlpha + 0.05);
      if (this.menuAlpha < 1) this.menuAlpha = displayAlpha(this.menuAlpha + 0.1);
    } else if (this.menuAlpha > 0) this.menuAlpha = displayAlpha(this.menuAlpha - 0.1);
  }
}
