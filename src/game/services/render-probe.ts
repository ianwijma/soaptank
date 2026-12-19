import type { TextureHost } from './perf-monitor';

/**
 * What the developer tools may read of the game stage's renderer (docs/preview-dev-tools-spec.md,
 * section 4): the game canvas, the renderer (for the texture estimate and the GL renderer string),
 * its resolution and the efficiency setting. Set by the viewport that owns the renderer, cleared
 * when it goes; read only, on demand, so it costs a few closures and nothing per frame.
 */
export interface RenderProbe {
  canvas: HTMLCanvasElement;
  renderer: TextureHost;
  /** The WebGL context, when the renderer has one. */
  gl: WebGLRenderingContext | WebGL2RenderingContext | null;
  /** Canvas pixels per stage pixel. */
  resolution(): number | null;
  efficient(): boolean | null;
}

let current: RenderProbe | null = null;

export function setRenderProbe(probe: RenderProbe | null) {
  current = probe;
}

export function getRenderProbe(): RenderProbe | null {
  return current;
}
