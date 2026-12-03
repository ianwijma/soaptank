/**
 * What to do with the canvas on this draw: build the picture from the world (`draw`), render the
 * picture already built again (`repaint`), or leave the canvas as it is (`keep`).
 */
export type PictureAction = 'draw' | 'repaint' | 'keep';

/**
 * The one place that decides whether the game picture is held. While the world is paused its
 * artwork still advances, so the renderer keeps the picture it drew when the pause began.
 */
export class HeldPicture {
  private held: { resolution: number; textures: number; scene: readonly number[] } | null = null;

  /**
   * `resolution` is the canvas resolution: a new one clears the canvas, so the held picture is
   * rendered again. `textures` counts the swaps of the artwork's textures (the old ones are
   * destroyed at a swap): a new count renders the held picture again with the new ones, so it
   * never keeps a reference to destroyed textures. `scene` lists everything the player can change
   * while paused that alters what is in the picture: a change builds it again.
   */
  next(paused: boolean, resolution: number, scene: readonly number[], textures = 0): PictureAction {
    const held = this.held;
    this.held = paused ? { resolution, textures, scene } : null;
    if (!held || !paused || scene.some((value, index) => value !== held.scene[index]))
      return 'draw';
    return resolution === held.resolution && textures === held.textures ? 'keep' : 'repaint';
  }
}
