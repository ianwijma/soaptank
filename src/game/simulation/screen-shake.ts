import type { Vec } from '../core/types';

// A display object stores coordinates as twips.
const pixels = (value: number) => Math.trunc(value * 20) / 20 || 0;

/**
 * A run's screen shake. It is rule state: hit tests read the offset, so rule events start it,
 * `World.step` alone advances it and no setting touches it. Whether it is drawn is the
 * renderer's business.
 */
export class ScreenShake {
  position: Vec = { x: 0, y: 0 };
  remaining = 0;
  private baseline: Vec = { x: 0, y: 0 };
  private start = 0;
  private counter = 0;

  shake(frames: number) {
    if (this.remaining !== 0) return;
    this.remaining = this.start = frames;
    this.counter = 3;
    this.baseline = { ...this.position };
  }
  private resetPosition() {
    if (this.position.x === this.baseline.x && this.position.y === this.baseline.y) return;
    this.remaining = 0;
    // The baseline is passed on, not the computed reset delta.
    const x = this.baseline.x,
      y = this.baseline.y;
    this.baseline.x = Math.round(x);
    this.baseline.y = Math.round(y);
    this.position = {
      x: pixels(pixels(x) + this.baseline.x),
      y: pixels(pixels(y) + this.baseline.y),
    };
  }
  tick(random: () => number) {
    if (this.remaining <= 0) return;
    this.remaining--;
    if (this.remaining === 0) this.resetPosition();
    else if (--this.counter === 0) {
      this.counter = 3;
      const amplitude = this.start > 45 ? 4 : 2,
        fraction = this.remaining / this.start;
      const roll = () => Math.round(random() * (amplitude * 2 + 0.8) - amplitude - 0.4);
      const x = this.baseline.x + roll() * fraction,
        y = this.baseline.y + roll() * fraction;
      // The candidate is assigned before the rounded delta is added a second time.
      this.position = {
        x: pixels(pixels(x) + Math.round(x - this.position.x)),
        y: pixels(pixels(y) + Math.round(y - this.position.y)),
      };
    }
  }
}
