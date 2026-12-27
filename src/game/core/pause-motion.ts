import { displayAlpha } from './display-values';

/** The last value of `PauseMotion.progress`. */
export const PAUSE_PROGRESS_LAST = 39;

/** The fades of the pause screen. All values advance in stage frames. */
export class PauseMotion {
  /** `info`: "My tank" is over the menu; `covered`: another screen, the settings. */
  phase: 'menu' | 'info' | 'covered' | 'closing' = 'menu';
  age = 0;
  /** Counts 0 to 39 while the pause opens and back down to -1 while it closes; it gates resume. */
  progress = 0;
  /** Everything that lies over the game, but for the dim. */
  layerAlpha = 0;
  /** The menu itself: gone while "My tank" or the settings are there. */
  menuAlpha = 1;
  /** "My tank", over the menu. */
  infoAlpha = 0;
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
      if (this.infoAlpha < 1) this.infoAlpha = displayAlpha(this.infoAlpha + 0.1);
    } else if (this.infoAlpha > 0) this.infoAlpha = displayAlpha(this.infoAlpha - 0.1);
    // Whatever is over the menu by then: it may be opened before the pause is quite there.
    if (this.layerAlpha < 1) this.layerAlpha = displayAlpha(this.layerAlpha + 0.05);
    if (this.phase === 'menu') {
      if (this.menuAlpha < 1) this.menuAlpha = displayAlpha(this.menuAlpha + 0.1);
    } else if (this.menuAlpha > 0) this.menuAlpha = displayAlpha(this.menuAlpha - 0.1);
  }
}
