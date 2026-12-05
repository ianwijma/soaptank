export interface MainFlash {
  color: number;
  fillAlpha: number;
  alpha: number;
}
// A display object stores alpha as an 8.8 color transform.
const alpha = (value: number) => Math.trunc(value * 256) / 256 || 0;

/** Screen flashes, independent of the world and its camera. Drawing only: no rule reads them. */
export class MainEffects {
  flashes: MainFlash[] = [];
  /** A stage ages these on its own clock. Without one, the world's step does. */
  hosted = false;

  flash(color = 0xffffff, fillAlpha = 1) {
    const flash = { color: color >>> 0, fillAlpha, alpha: 1 };
    this.flashes.push(flash);
    return flash;
  }
  tick() {
    for (let i = 0; i < this.flashes.length; i++) {
      const flash = this.flashes[i];
      if (flash.alpha <= 0) this.flashes.splice(i--, 1);
      else flash.alpha = alpha(flash.alpha - 0.05);
    }
  }
}
