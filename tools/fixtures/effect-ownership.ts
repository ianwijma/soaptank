import type { CombatEffectsView } from '../../src/game/render/combat-effects-view';
import { setEffectFixturePose } from './effect-pose';
import { Container } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { fixtureRenderer } from './fixture-renderer';
import { changedPixels } from './picture-pixels';
import { combatEffect } from '../../src/game/simulation/effects';
import { World } from '../../src/game/simulation/world';

/** Controlled effect-creation contexts and same-ID objects, through the production renderer. */
export async function showEffectOwnershipProof(pack: AssetPack, host: HTMLElement) {
  const world = new World([], [], 12),
    renderer = await fixtureRenderer(pack, host);
  world.fieldDisplays.selectTutorial(world.field, 0);
  world.cache.store({
    col: 1,
    row: 0,
    scale: 1,
    enemies: [],
    cleared: false,
    boss: false,
    tutorial: 0,
  });
  world.jump({ x: 1, y: 0 });
  const next = world.transit!.next;
  await renderer.settle(world, { ...DEFAULT_SETTINGS, shake: false });
  const canvas = document.createElement('canvas');
  canvas.width = 550;
  canvas.height = 450;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const draw = () => {
    renderer.draw(world, { ...DEFAULT_SETTINGS, shake: false });
    context.clearRect(0, 0, 550, 450);
    context.drawImage(renderer.app.canvas, 0, 0, 550, 450);
    return context.getImageData(0, 0, 550, 450).data;
  };
  const effects = (renderer as unknown as { combatEffects: CombatEffectsView }).combatEffects;
  const bottom = effects.bottom,
    top = effects.top;
  const nodes = (layer: Container) =>
    (layer === bottom ? effects.lower(world.field)!.content : layer).children;
  try {
    const before = draw(),
      control = changedPixels(before, draw());
    const first = combatEffect(
      7000,
      'impact',
      {
        randomRotation: false,
        layer: 'bottom',
      },
      world.effectEngine.artwork,
    );
    setEffectFixturePose(first, 2, { x: -80, y: 0 });
    world.effectEngine.create(first, 'bottom', next);
    const painted = draw(),
      originalNode = nodes(bottom)[0];
    const actualParent = {
      count: nodes(bottom).length,
      position: originalNode?.getGlobalPosition(),
      changedPixels: changedPixels(before, painted),
      control,
    };
    const second = combatEffect(
      7000,
      'impact',
      {
        randomRotation: false,
        layer: 'top',
      },
      world.effectEngine.artwork,
    );
    setEffectFixturePose(second, 2, { x: 80, y: 0 });
    world.effectEngine.create(second, 'top', world.field);
    draw();
    const duplicateIds = {
      bottom: nodes(bottom).length,
      top: nodes(top).length,
      distinct: nodes(bottom)[0] !== nodes(top)[0],
    };
    const secondNode = nodes(top)[0];
    world.effectEngine.create(first, 'top', next);
    draw();
    const reparent = {
      bottom: nodes(bottom).length,
      top: nodes(top).length,
      retained: nodes(top)[1] === originalNode,
      order: nodes(top)[0] === secondNode,
      positions: nodes(top).map((c) => c.getGlobalPosition()),
    };
    return { actualParent, duplicateIds, reparent };
  } finally {
    renderer.destroy();
    host.replaceChildren(canvas);
  }
}
