import type { StartLook } from '@/game/render/look';
import type { PictureMaker } from '@/game/render/photoreal/picture-request';
import { FILM_R, FILM_STRIDE, FILM_X, FILM_Y } from '@/game/render/tank-film-hook';
import { TEST_BUBBLE_COLOR, TEST_GROUND_COLOR, TEST_LOOK_MARKER } from './marker';

export { TEST_LOOK_MARKER };

/** The module this one stands in for: what is typed against it cannot drift from it. */
type RealLook = typeof import('@/game/render/look');

/*
 * The start of the test build (`docs/photoreal-only-spec.md`, section 7, decision 288). CI has no
 * graphics chip and every browser test opens a fresh page, so the device check, the 14.5 MB of
 * files and the full-window reef cost seconds in each test. Here Play shows as soon as the artwork
 * is made. A photoreal file is loaded when the game first asks for it, through the real loader.
 *
 * `next.config.ts` puts this module in the place of `src/game/render/look/index.ts` when
 * `SOAPTANK_TEST_LOOK=1`, and refuses to do so for a release or a preview. The real start is tested
 * on the shipped build (`e2e/shipped/`), where `test-look-absent.spec.ts` looks for the marker.
 */

if (typeof window !== 'undefined')
  (window as unknown as { __soaptankTestLook: string }).__soaptankTestLook = TEST_LOOK_MARKER;

/**
 * The light picture maker of the test build: plain blue circles on a 2D canvas, no WebGL, no
 * files, the same interface as the real one. A spec that needs the real pictures sets
 * `window.__soaptankRealPictures = true` in an init script; this hook exists only here.
 */
const lightMaker = (): PictureMaker => ({
  paint(target, request) {
    const w = Math.ceil(request.width * request.pixelRatio),
      h = Math.ceil(request.height * request.pixelRatio);
    if (target.width !== w) target.width = w;
    if (target.height !== h) target.height = h;
    const ctx = target.getContext('2d') as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = TEST_BUBBLE_COLOR;
    const { circles, count } = request.circles;
    const turn = request.rotation ?? 0,
      cos = Math.cos(turn) * request.scale,
      sin = Math.sin(turn) * request.scale;
    for (let i = 0; i < count; i++) {
      const o = i * FILM_STRIDE,
        x = circles[o + FILM_X]!,
        y = circles[o + FILM_Y]!;
      ctx.beginPath();
      ctx.arc(
        (x * cos - y * sin + request.originX) * request.pixelRatio,
        (x * sin + y * cos + request.originY) * request.pixelRatio,
        Math.max(0.5, circles[o + FILM_R]! * request.scale * request.pixelRatio),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    for (const shield of request.shields ?? []) {
      ctx.strokeStyle = TEST_BUBBLE_COLOR;
      ctx.lineWidth = request.pixelRatio;
      ctx.beginPath();
      ctx.arc(
        request.originX * request.pixelRatio,
        request.originY * request.pixelRatio,
        shield.radius * request.scale * request.pixelRatio,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
    return 'ready';
  },
  /** A flat sand colour. */
  paintSand(target, request) {
    const w = Math.ceil(request.width * request.pixelRatio),
      h = Math.ceil(request.height * request.pixelRatio);
    if (target.width !== w) target.width = w;
    if (target.height !== h) target.height = h;
    const ctx = target.getContext('2d') as CanvasRenderingContext2D;
    ctx.fillStyle = TEST_GROUND_COLOR;
    ctx.fillRect(0, 0, w, h);
    return 'ready';
  },
  release() {},
});

export const importPictureMaker: RealLook['importPictureMaker'] = async (signal) => {
  if (
    typeof window !== 'undefined' &&
    (window as unknown as { __soaptankRealPictures?: boolean }).__soaptankRealPictures === true
  ) {
    const { createPictureMaker } = await import('@/game/render/photoreal/thumbnail');
    return createPictureMaker(signal);
  }
  return lightMaker();
};

/** No reef behind the menus: a full window of it costs seconds without a graphics chip. */
export const importMenuReef: RealLook['importMenuReef'] = async () => null;

/**
 * The game's renderer: the light one (`renderer.ts`). A spec about what the real picture shows (its
 * canvas HUD, shots, effects, repair) sets `window.__soaptankRealRenderer = true` in an init script.
 */
export const importGameRenderer: RealLook['importGameRenderer'] = async () => {
  if (
    typeof window !== 'undefined' &&
    (window as unknown as { __soaptankRealRenderer?: boolean }).__soaptankRealRenderer === true
  )
    return (await import('@/game/render/pixi-renderer')).GameRenderer;
  return (await import('./renderer')).TestRenderer;
};

export const startLook: StartLook = {
  importDeviceCheck: async () => ({
    checkDevice: () => ({
      ok: true,
      webgl2: true,
      shader: true,
      shaderLog: '',
      renderer: TEST_LOOK_MARKER,
    }),
  }),
  loadFiles: async () => {},
  backdrop: false,
};
