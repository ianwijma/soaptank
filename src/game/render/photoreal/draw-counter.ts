// Counts the draw calls of the WebGL context (docs/photoreal-test-spec.md, section 7). Only the
// photoreal test makes one; without the switch nothing is wrapped.

const CALLS = [
  'drawElements',
  'drawArrays',
  'drawElementsInstanced',
  'drawArraysInstanced',
  'drawRangeElements',
] as const;

type Drawing = Record<(typeof CALLS)[number], (...args: unknown[]) => unknown>;

export class DrawCounter {
  private count = 0;
  private readonly restores: (() => void)[] = [];

  constructor(gl: WebGLRenderingContext | WebGL2RenderingContext | null | undefined) {
    if (!gl) return;
    const target = gl as unknown as Partial<Drawing>;
    for (const name of CALLS) {
      const original = target[name];
      if (typeof original !== 'function') continue;
      target[name] = (...args: unknown[]) => {
        this.count++;
        return original.apply(gl, args);
      };
      this.restores.push(() => {
        target[name] = original;
      });
    }
  }

  /** The calls counted since the last take, and starts counting again from zero. */
  take(): number {
    const count = this.count;
    this.count = 0;
    return count;
  }

  destroy() {
    for (const restore of this.restores.splice(0)) restore();
  }
}
