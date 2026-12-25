import { importActorFixtures } from './actor-attachments';
import { importAvatarFixture } from './avatar-attachments';
import { parseFixtureQuery } from './look';
import { Application, Graphics } from 'pixi.js';
import { HUD, LIFE_REST_Y } from '../../src/game/core/hud';
import { STARTER } from '../../src/game/data/catalog';
import { dewdropPalette } from '../../src/game/render/dewdrop-palette';
import { hudSkinFor } from '../../src/game/render/hud-skin';
import { HudView } from '../../src/game/render/hud-view';
import { MinimapView } from '../../src/game/render/minimap-view';
import { TacticalHudView } from '../../src/game/render/tactical-hud-view';
import { createTank } from '../../src/game/simulation/tank';
import { World, emptyInput } from '../../src/game/simulation/world';

const SIZE = { width: 550, height: 450 };

/** One primary row and a secondary weapon, as in the HUD layout fixture. */
const DESIGN = {
  ...STARTER,
  name: 'Glass Capsule Tank',
  parts: [STARTER.parts[0], STARTER.parts[1], { ...STARTER.parts[1], type: 3015, key: 'rockets' }],
};

/**
 * The Pixi HUD (life and weapon panels, compact minimap, tactical HUD) over a flat water colour of
 * the light in the address (`&light=0..1`, 1 when missing), in the look of the address. The water
 * is the Dewdrop background's first stop; the real background arrives with its own step.
 * `&water=rrggbb` paints another water behind the same HUD, to show what the panels let through.
 */
export async function showHudGlass(host: HTMLElement) {
  const light = parseFixtureQuery(location.search).light ?? 1;
  const { look } = parseFixtureQuery(location.search);
  const water = new URLSearchParams(location.search).get('water');
  const app = new Application();
  await app.init({
    ...SIZE,
    resolution: 2,
    background: water ? parseInt(water, 16) : dewdropPalette(light).bg.stops[0]!.color,
    autoStart: false,
    preference: 'webgl',
    preserveDrawingBuffer: true,
  });
  const world = new World([], [DESIGN], 50);
  world.player = createTank(world.nextId(), DESIGN, 'player', 0, 0, 50, 1);
  importAvatarFixture(world);
  world.field.enemies = [createTank(1000, STARTER, 'enemy', 150, -60)];
  importActorFixtures(world);
  world.allies = [createTank(1001, STARTER, 'ally', -120, 40)];
  importActorFixtures(world);
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  world.player.life = Math.round(world.player.maxLife * 0.7);
  world.hud.lifeY = LIFE_REST_Y;
  world.hud.revealFire();
  world.hud.fireY = HUD.fire.y;
  // The compact map, as on the boards: the start field and four neighbours, one of them cleared.
  world.mapMode = 1;
  const home = world.field;
  for (const [col, row, cleared] of [
    [1, 0, true],
    [0, -1, false],
    [-1, 1, false],
    [1, -1, false],
  ] as const) {
    world.fields.set(`${col},${row}`, { ...home, col, row, cleared });
    world.connections.set(`${col},${row}`, { from: { col: 0, row: 0 }, to: { col, row } });
  }
  world.step({ ...emptyInput() });
  world.hud.lifeY = LIFE_REST_Y;
  world.hud.fireY = HUD.fire.y;

  const minimap = new MinimapView(),
    hud = new HudView(),
    tactical = new TacticalHudView();
  // Three discs stand in for tanks so the tactical marks have something to ring.
  const tanks = new Graphics();
  for (const [x, y] of [
    [275, 225],
    [425, 165],
    [155, 265],
  ] as const)
    tanks.circle(x, y, 14).fill({ color: dewdropPalette(light).player, alpha: 0.85 });
  app.stage.addChild(tanks, tactical.root, minimap.root, hud.root);
  const canvas = document.createElement('canvas');
  // Kept at the renderer's 2x so the capsule edges are judged sharp.
  canvas.width = SIZE.width * 2;
  canvas.height = SIZE.height * 2;
  canvas.style.cssText = `width:${SIZE.width}px;height:${SIZE.height}px`;
  host.replaceChildren(canvas);
  try {
    // The renderer's own choice: a skin in the new look from the pinned light, none in classic.
    const skin = hudSkinFor(look, world);
    tactical.update(world.tacticalHud, undefined, undefined, skin);
    minimap.update(world, undefined, undefined, skin);
    hud.update(world, undefined, skin);
    app.render();
    canvas.getContext('2d')!.drawImage(app.canvas, 0, 0, SIZE.width * 2, SIZE.height * 2);
    // What the HUD was given, for the e2e: the skin itself, not the water behind it.
    return {
      light,
      look,
      skin: skin && { uiLight: skin.uiLight, waterInk: skin.waterInk, hairWidth: skin.hairWidth },
      // Where the life panel is painted, in stage pixels.
      panel: hud.paintedPanels().bars,
    };
  } finally {
    // The page copy above is what the fixture shows; the live app is not needed any more.
    hud.destroy();
    minimap.destroy();
    tactical.destroy();
    app.destroy({ removeView: true }, { children: true });
  }
}
