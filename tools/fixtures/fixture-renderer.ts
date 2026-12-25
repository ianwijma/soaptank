/**
 * The one way a fixture gets the game renderer: photoreal, gated as the game gates it (nothing is
 * read before a whole picture was drawn). Fixture bundle only.
 */
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Settings } from '../../src/game/core/types';
import { GameRenderer, type DrawOutcome } from '../../src/game/render/pixi-renderer';
import type { World } from '../../src/game/simulation/world';
import { visibleBubbleSprites } from './bubble-sprites';

/** A first picture that takes longer than this (ms) is a failure. */
const SETTLE_MS = 30000;

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

class FixtureGameRenderer extends GameRenderer {
  private settled = false;

  /**
   * Draws until the picture is whole: reef, atlas and the field's guns are up. A draw empties
   * `world.drainFx()`, so settle before making the FX records the fixture wants to see.
   */
  async settle(world: World, settings: Settings = DEFAULT_SETTINGS) {
    this.settled = false;
    this.unsee();
    const deadline = performance.now() + SETTLE_MS;
    for (;;) {
      const outcome = super.draw(world, settings);
      if (outcome === 'ok') break;
      if (outcome !== 'waiting')
        throw new Error(`Photoreal settle: ${outcome} (${String(this.failure)})`);
      if (performance.now() > deadline)
        throw new Error(`Photoreal settle: no whole picture after ${SETTLE_MS} ms`);
      await nextFrame();
    }
    this.showPhotoreal();
    this.settled = true;
    const shown = this.photorealState();
    if (!shown.film || shown.sprites)
      throw new Error(`Not a photoreal picture: ${JSON.stringify(shown)}`);
  }

  override draw(world: World, settings: Settings, alpha = 1): DrawOutcome {
    // Without this a fixture that forgets `settle` would pass on an unfinished picture.
    if (!this.settled) throw new Error('Draw before settle');
    const outcome = super.draw(world, settings, alpha);
    if (outcome !== 'ok')
      throw new Error(`Draw after settle: ${outcome} (${String(this.failure)})`);
    return outcome;
  }

  /** Proof of what draws the tanks: the film hook, and no bubble sprite of the other looks. */
  photorealState() {
    const inner = this as unknown as {
      photorealHandle?: { film?: { active: boolean } };
      tankNodes: Map<unknown, Parameters<typeof visibleBubbleSprites>[0]>;
    };
    let sprites = 0;
    for (const node of inner.tankNodes.values()) sprites += visibleBubbleSprites(node);
    return {
      film: !!inner.photorealHandle?.film?.active,
      tanks: inner.tankNodes.size,
      sprites,
    };
  }
}

/** `externalMainEffects` is GameRenderer's: shake and flashes are painted outside the canvas. */
export async function fixtureRenderer(
  pack: AssetPack,
  host: HTMLElement,
  settings: Settings = DEFAULT_SETTINGS,
  externalMainEffects = false,
) {
  const renderer = new FixtureGameRenderer(pack, externalMainEffects);
  renderer.photoreal = true;
  await renderer.init(host, settings);
  return renderer;
}

/**
 * Old look only: goes with steps 13 and 14. For the few tests that are about an old look's paint;
 * nothing else may use it.
 */
export async function oldLookRenderer(
  pack: AssetPack,
  host: HTMLElement,
  settings: Settings = DEFAULT_SETTINGS,
  externalMainEffects = false,
) {
  const renderer = new GameRenderer(pack, externalMainEffects);
  await renderer.init(host, settings);
  return renderer;
}
