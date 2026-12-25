import type { WorldMode } from '../core/types';

/**
 * What to do with the canvas on this draw: build the picture from the world (`draw`), render the
 * picture already built again (`repaint`), or leave the canvas as it is (`keep`).
 */
export type PictureAction = 'draw' | 'repaint' | 'keep';

/**
 * Whether a screen over the game holds its picture: pause, the upgrade and edit menus and the win
 * panel. The world's artwork still advances under them. `menuOpen` is true while an upgrade or
 * edit menu is up, whatever the mode says: an edit that opens the secondary-weapon help changes
 * the mode while the menu is still closing.
 */
export function screenHoldsPicture(mode: WorldMode, menuOpen: boolean) {
  return menuOpen || mode === 'paused' || mode === 'upgrade' || mode === 'won';
}

/**
 * Whether a held picture also carries the screen flashes of its moment. Only in pause, which the
 * edit menu runs in. A flash on screen when the upgrade menu or the win panel opens fades as
 * usual instead of covering them for as long as they stay open.
 */
export function screenHoldsFlashes(mode: WorldMode) {
  return mode === 'paused';
}

/**
 * Keeps the picture the renderer drew when a hold began (`screenHoldsPicture` says when one is
 * on).
 */
export class HeldPicture {
  private held: { resolution: number; textures: number; scene: readonly number[] } | null = null;

  /** The canvas lost its picture and what it was built from: the next draw builds it in full. */
  forget() {
    this.held = null;
  }

  /**
   * `resolution` is the canvas resolution: a new one clears the canvas, so the held picture is
   * rendered again. `scene` lists everything that can change during a hold and alters what is in
   * the picture: a change builds it again. `textures` counts the swaps of the artwork's textures
   * (the old ones are destroyed at a swap): a new count renders the held picture again with the
   * new ones, so it never keeps a reference to destroyed textures.
   */
  next(hold: boolean, resolution: number, scene: readonly number[], textures = 0): PictureAction {
    const held = this.held;
    this.held = hold ? { resolution, textures, scene } : null;
    if (!held || !hold || scene.some((value, index) => value !== held.scene[index])) return 'draw';
    return resolution === held.resolution && textures === held.textures ? 'keep' : 'repaint';
  }
}
