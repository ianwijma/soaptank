import type { Settings, Vec } from '../core/types';
import type { World } from '../simulation/world';

export const NO_SHAKE: Readonly<Vec> = Object.freeze({ x: 0, y: 0 });

/**
 * The offset to draw. The shake setting only decides this; the rules shake either way.
 * While a dialog stops the world the picture shows the held offset where the shake stopped.
 */
export const drawnShake = (world: World, settings: Settings): Readonly<Vec> =>
  settings.shake ? world.shake.position : NO_SHAKE;

/**
 * What to add to a collapse ring's position when drawing. The rules bake the shake offset of
 * the moment it began into that position; it stays there only when shake is drawn.
 */
export const collapseShakeCorrection = (world: World, settings: Settings): Readonly<Vec> => {
  if (!world.collapse || settings.shake) return NO_SHAKE;
  const { x, y } = world.collapse.shakeAtStart;
  return { x: -x, y: -y };
};
