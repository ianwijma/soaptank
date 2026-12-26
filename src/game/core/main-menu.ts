import { displayAlpha } from './display-values';

/** Main menu motion: the title countdown and the control fade in and out. */
export class MainMenuMotion {
  age = 0;
  parked = true;
  controlAlpha = 0;
  titleAlpha = 1;
  private titleCounter = 95;
  private direction: 'in' | 'out' = 'in';
  private delay = -1;
  get busy() {
    return this.delay >= 0;
  }
  open() {
    if (this.busy) return false;
    this.direction = 'out';
    this.delay = 30;
    return true;
  }
  back() {
    if (this.busy) return false;
    this.parked = false;
    this.direction = 'in';
    return true;
  }
  /** Back at any time: a menu that is still going comes back from where it is. */
  turnBack() {
    this.delay = -1;
    this.back();
  }
  advance() {
    this.age++;
    if (this.titleCounter > 0) this.titleCounter--;
    else if (this.titleCounter === 0) {
      this.titleCounter = -1;
      this.parked = false;
      this.direction = 'in';
    }
    if (this.delay > 0) this.delay--;
    else if (this.delay === 0) {
      this.parked = true;
      this.delay = -1;
    }
    const fade = (alpha: number) =>
      this.direction === 'in'
        ? alpha < 1
          ? displayAlpha(alpha + 0.05)
          : alpha
        : alpha > 0
          ? displayAlpha(alpha - 0.05)
          : alpha;
    this.controlAlpha = fade(this.controlAlpha);
    this.titleAlpha = fade(this.titleAlpha);
  }
}
