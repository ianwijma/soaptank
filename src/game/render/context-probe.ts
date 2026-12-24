// Pixi asks once whether the browser can do WebGL and keeps that answer for the life of the page
// (`isWebGLSupported`). Asked at a bad moment, every later renderer would fail, also after the
// trouble is over. So this is asked first, and Pixi only when a context can be made now.

/**
 * Takes a canvas's context away at once, and for good: a canvas that has none yet is given one and
 * loses it in the same step, and whoever asks later gets none. A Pixi start that is still on its
 * way then fails; given the lost context it would never end (it compiles test shaders until one
 * compiles, which none does there) and would freeze the page.
 */
export function loseCanvasContext(canvas: HTMLCanvasElement): void {
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  canvas.getContext = () => null;
}

/** Throws when no WebGL context can be made now; releases the one it made. */
export function requireContext(): void {
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  // No size: nothing is allocated for drawing.
  canvas.width = canvas.height = 0;
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  if (!gl) throw new Error('no graphics context');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
}
