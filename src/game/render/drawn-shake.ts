import type { Settings, Vec } from '../core/types';
import type { World } from '../simulation/world';

export const NO_SHAKE: Readonly<Vec> = Object.freeze({ x: 0, y: 0 });

/** The offset to draw. The shake setting only decides this; the rules shake either way. */
export const drawnShake = (world: World, settings: Settings): Readonly<Vec> =>
  settings.shake ? world.shake.position : NO_SHAKE;
