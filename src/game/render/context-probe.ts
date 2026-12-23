// Pixi asks once whether the browser can do WebGL and keeps that answer for the life of the page
// (`isWebGLSupported`). Asked at a bad moment, every later renderer would fail, also after the
// trouble is over. So this is asked first, and Pixi only when a context can be made now.

/** Throws when no WebGL context can be made now; releases the one it made. */
/**
 * Takes a canvas's context away at once. A canvas that has none yet is given one and loses it in
 * the same step: whoever asks later gets that lost one, so none can come alive afterwards.
 */
export function loseCanvasContext(canvas: HTMLCanvasElement): void {
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
}

export function requireContext(): void {
  if (typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  // No size: nothing is allocated for drawing.
  canvas.width = canvas.height = 0;
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
  if (!gl) throw new Error('no graphics context');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
}
