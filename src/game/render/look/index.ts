import type { DeviceCheckResult } from '../photoreal/device-check';
import { photorealFiles } from '../photoreal/file-loader';
import type { MenuReef } from '../photoreal/menu-reef-view';
import type { PictureMaker } from '../photoreal/picture-request';
import type { StageRendererClass } from '../picture-renderer';

/*
 * What the loading screen does before the game opens, and what draws the tank pictures and the game: the
 * one place the test build swaps (`docs/photoreal-only-spec.md`, section 7). A build made with
 * `SOAPTANK_TEST_LOOK=1` has `tools/test-look/index.ts` in the place of this module
 * (`next.config.ts`); that code is in no other build, and no address, storage key or setting leads
 * to it. Import it only as `@/game/render/look`: that is the name the swap looks for.
 */
export interface StartLook {
  /** The code of the device check, a chunk of its own (a load that fails is tried again). */
  importDeviceCheck(): Promise<{ checkDevice(): DeviceCheckResult }>;
  /** Loads what must be in before Play (decision 277: every photoreal file). */
  loadFiles(): Promise<void>;
  /** Whether the start screen shows its reef and icon (decisions 278 and 289). */
  readonly backdrop: boolean;
}

/**
 * The picture maker of the tank pictures (decision 288): the real one, a chunk of its own. The test
 * build swaps this module for a very light maker (plain blue circles), and gives the real one only
 * to a spec that asks for it.
 */
export const importPictureMaker = async (signal?: AbortSignal): Promise<PictureMaker> => {
  const { createPictureMaker } = await import(
    /* webpackChunkName: "photoreal" */ '../photoreal/thumbnail'
  );
  return createPictureMaker(signal);
};

/**
 * The live reef behind the menus, in the same chunk as the picture maker. The test build has none
 * (null), as it has no reef on the loading screen.
 */
export const importMenuReef = async (signal: AbortSignal): Promise<MenuReef | null> => {
  const { createMenuReef } = await import(
    /* webpackChunkName: "photoreal" */ '../photoreal/menu-reef-view'
  );
  return createMenuReef(signal);
};

/**
 * The renderer of the game's picture, a chunk of its own. The test build swaps this module and can
 * give a very light renderer instead (plain blue circles, no WebGL).
 */
export const importGameRenderer = async (): Promise<StageRendererClass> =>
  (await import('../pixi-renderer')).GameRenderer;

export const startLook: StartLook = {
  importDeviceCheck: () => import('../photoreal/device-check'),
  loadFiles: () => photorealFiles.start(),
  backdrop: true,
};
