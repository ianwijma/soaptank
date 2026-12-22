import { filmShaderWorks } from './film-shader';

/*
 * The device check when the game opens (`docs/photoreal-only-spec.md`, section 2, "Order when the
 * game opens"): one small WebGL2 context, the film shader compiled on it, the name of the graphics
 * chip read, and the context released again. A context that cannot be made is tried three times
 * inside one check. When it fails the 14.5 MB of files are not downloaded.
 */

/** Tries to make the context inside one check. */
export const DEVICE_CHECK_TRIES = 3;

export interface DeviceCheckResult {
  ok: boolean;
  /** WebGL2 context made. */
  webgl2: boolean;
  /** The film shader compiled and linked. */
  shader: boolean;
  /** The shader's log when it failed, cut to 500 characters (for the report). */
  shaderLog: string;
  /** The name of the graphics chip, or an empty string. */
  renderer: string;
}

/** What the check needs of the browser; a test brings its own. */
export interface DeviceCheckEnv {
  /** A WebGL2 context on a fresh 1x1 canvas, or null. May throw. */
  makeContext(): { gl: WebGL2RenderingContext; release(): void } | null;
  shaderWorks(gl: WebGL2RenderingContext): { ok: boolean; log: string };
}

export const browserDeviceEnv: DeviceCheckEnv = {
  makeContext() {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const gl = canvas.getContext('webgl2');
    if (!gl) return null;
    return {
      gl,
      release() {
        // The context goes at once, not when the garbage collector gets to it.
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        canvas.width = canvas.height = 0;
      },
    };
  },
  shaderWorks: filmShaderWorks,
};

/** The name of the graphics chip: the unmasked one where the browser tells it, else the plain one. */
function rendererName(gl: WebGL2RenderingContext): string {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    return typeof name === 'string' ? name : '';
  } catch {
    return '';
  }
}

function contextLost(gl: WebGL2RenderingContext): boolean {
  try {
    return typeof gl.isContextLost === 'function' && gl.isContextLost();
  } catch {
    return false;
  }
}

function releaseQuietly(made: { release(): void }) {
  try {
    made.release();
  } catch {
    // Released by the browser later.
  }
}

export function checkDevice(env: DeviceCheckEnv = browserDeviceEnv): DeviceCheckResult {
  for (let attempt = 0; attempt < DEVICE_CHECK_TRIES; attempt++) {
    let made: ReturnType<DeviceCheckEnv['makeContext']> = null;
    try {
      made = env.makeContext();
    } catch {
      made = null;
    }
    if (!made) continue;
    // A context that arrives already lost is no context: the next try may get a good one.
    if (contextLost(made.gl)) {
      releaseQuietly(made);
      continue;
    }
    let shader: { ok: boolean; log: string };
    let renderer = '';
    try {
      renderer = rendererName(made.gl);
      shader = env.shaderWorks(made.gl);
    } catch (error) {
      shader = { ok: false, log: error instanceof Error ? error.message : String(error) };
    }
    // Lost while the shader was tried: its failure says nothing about the shader.
    const lostMeanwhile = !shader.ok && contextLost(made.gl);
    releaseQuietly(made);
    if (lostMeanwhile) continue;
    return {
      ok: shader.ok,
      webgl2: true,
      shader: shader.ok,
      shaderLog: shader.log.slice(0, 500),
      renderer,
    };
  }
  return { ok: false, webgl2: false, shader: false, shaderLog: '', renderer: '' };
}
