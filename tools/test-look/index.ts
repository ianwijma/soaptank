import type { StartLook } from '@/game/render/look';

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

/** Only in the test build: `e2e/test-look.spec.ts` finds it there, no shipped build may hold it. */
export const TEST_LOOK_MARKER = 'soaptank-test-look';

if (typeof window !== 'undefined')
  (window as unknown as { __soaptankTestLook: string }).__soaptankTestLook = TEST_LOOK_MARKER;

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
