import type { AssetPack } from '../../src/game/assets/asset-pack';
import { World } from '../../src/game/simulation/world';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Field } from '../../src/game/core/types';
import type { FieldUnderAvatarView } from '../../src/game/render/field-under-avatar-view';
import type { GameRenderer } from '../../src/game/render/pixi-renderer';
import fixture from '../../tests/fixtures/under-avatar-paint.json';
import { fixtureRenderer, oldLookRenderer } from './fixture-renderer';

export async function showUnderAvatarPaint(pack: AssetPack, host: HTMLElement) {
  const game = await gameControls(pack, host);
  return { game, photoreal: await photorealPoses(pack, host) };
}

type Sample = (typeof fixture.samples)[number];

/** A world whose field under the avatar was put where the sample has it. */
function sampleWorld(sample: Sample) {
  const world = new World([], [], 172, undefined, undefined, [], () => ({
    resolution: 'resolved',
    scaleX: 1,
    scaleY: 1,
  }));
  // Explicit artificial display operations; scalar/map edits are not a pose oracle.
  if (sample.rotation === 0) {
    world.fieldDisplays.moveCurrent(world.field, { x: 1, y: 0 });
    world.fieldDisplays.updateMasks(world.field);
    world.fieldDisplays.moveCurrent(world.field, { x: sample.x - 1, y: sample.y });
  } else world.fieldDisplays.moveCurrent(world.field, { x: sample.x, y: sample.y });
  return world;
}

const viewsOf = (renderer: GameRenderer) =>
  (renderer as unknown as { underAvatarNodes?: Map<Field, FieldUnderAvatarView> }).underAvatarNodes;

const worldState = (world: World) =>
  JSON.stringify([world.fieldDisplays.read(world.field), world.rng.state]);

/** Whether the view still has the pose its display has. */
function posed(view: FieldUnderAvatarView, world: World) {
  const read = world.fieldDisplays.read(world.field);
  return (
    Math.abs(view.root.scale.x - read.root.pose.matrix.a) < 1e-12 &&
    Math.abs(view.under.x - read.slots.avatarUnder.pose.x) < 1e-12
  );
}

/**
 * Old look only: goes with step 14. Calls the actual GameRenderer branch for the flat bubble under
 * the avatar (`field-under-avatar-view.ts`), which photoreal never draws; absent production
 * integration paints nothing.
 */
async function gameControls(pack: AssetPack, host: HTMLElement) {
  const settings = { ...DEFAULT_SETTINGS };
  const renderer = await oldLookRenderer(pack, host, settings, true);
  const views = () => viewsOf(renderer);
  const samplePixels = (x = 275, y = 225) => {
    renderer.app.render();
    const cv = document.createElement('canvas');
    cv.width = 550;
    cv.height = 450;
    const ctx = cv.getContext('2d')!;
    ctx.drawImage(renderer.app.canvas, 0, 0);
    return fixture.points.map(([dx, dy]) => [...ctx.getImageData(x + dx, y + dy, 1, 1).data]);
  };
  const results = [];
  let stable = true,
    pure = true,
    detachedRetained = true,
    reattachedRetained = true,
    obsoleteReleased = true;
  let previous: FieldUnderAvatarView | undefined;
  let exteriorPaint = '';
  try {
    for (const [i, sample] of fixture.samples.entries()) {
      if (sample.mode !== 'masked') continue;
      const world = sampleWorld(sample);
      const draw = () => {
        renderer.draw(world, settings);
        for (const child of renderer.app.stage.children) child.visible = child === renderer.root;
        for (const child of renderer.root.children) child.visible = child === renderer.underAvatars;
      };
      const before = worldState(world);
      draw();
      const view = views()?.get(world.field);
      obsoleteReleased &&=
        (!previous || previous.root.destroyed) &&
        views()?.size === 1 &&
        renderer.underAvatars.children.length === 1;
      previous = view;
      const pixels = samplePixels();
      draw();
      stable &&= !!view && views()?.get(world.field) === view;
      pure &&= before === worldState(world);
      results.push({ channel: 'game', i, pixels });
      if (i === 6) {
        exteriorPaint = renderer.app.canvas.toDataURL('image/png');
        // Changing raw gameplay/map scalars must not move the retained display.
        world.player.x += 31;
        world.player.y -= 27;
        world.field.col += 8;
        draw();
        pure &&= JSON.stringify(pixels) === JSON.stringify(samplePixels());
        world.fieldDisplays.orphan(world.field);
        draw();
        stable &&= view === views()?.get(world.field) && !!view?.root.visible;
        world.fieldDisplays.detach(world.field);
        draw();
        detachedRetained &&=
          !!view &&
          views()?.get(world.field) === view &&
          !view.root.visible &&
          !view.root.destroyed;
        world.fieldDisplays.attach(world.field, { x: -475, y: 0 });
        draw();
        reattachedRetained &&= !!view && view === views()?.get(world.field) && view.root.visible;
        world.fieldDisplays.beginCollapse(world.field);
        for (let n = 0; n < 51; n++) world.fieldDisplays.shrink(world.field);
        draw();
        pure &&= !!view && posed(view, world);
      }
    }
    return {
      results,
      stable,
      pure,
      detachedRetained,
      reattachedRetained,
      obsoleteReleased,
      exteriorPaint,
    };
  } finally {
    renderer.destroy();
  }
}

/**
 * The poses, retention and pure reads on photoreal. It keeps the same views but hides them behind
 * its own journey bubble, so neither paint nor visibility is checked here.
 */
async function photorealPoses(pack: AssetPack, host: HTMLElement) {
  const renderer = await fixtureRenderer(pack, host);
  let stable = true,
    pure = true,
    posedAll = true,
    obsoleteReleased = true,
    samples = 0;
  let previous: FieldUnderAvatarView | undefined;
  try {
    for (const sample of fixture.samples) {
      if (sample.mode !== 'masked') continue;
      const world = sampleWorld(sample),
        before = worldState(world);
      await renderer.settle(world);
      const view = viewsOf(renderer)?.get(world.field);
      obsoleteReleased &&= (!previous || previous.root.destroyed) && viewsOf(renderer)?.size === 1;
      previous = view;
      renderer.draw(world, DEFAULT_SETTINGS);
      stable &&= !!view && viewsOf(renderer)?.get(world.field) === view;
      pure &&= before === worldState(world);
      posedAll &&= !!view && posed(view, world);
      world.fieldDisplays.detach(world.field);
      renderer.draw(world, DEFAULT_SETTINGS);
      stable &&= !!view && viewsOf(renderer)?.get(world.field) === view && !view.root.destroyed;
      world.fieldDisplays.attach(world.field, { x: -475, y: 0 });
      world.fieldDisplays.beginCollapse(world.field);
      for (let n = 0; n < 51; n++) world.fieldDisplays.shrink(world.field);
      renderer.draw(world, DEFAULT_SETTINGS);
      stable &&= !!view && viewsOf(renderer)?.get(world.field) === view;
      posedAll &&= !!view && posed(view, world);
      samples++;
    }
    return { samples, stable, pure, posed: posedAll, obsoleteReleased };
  } finally {
    renderer.destroy();
  }
}
