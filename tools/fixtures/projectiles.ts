import { importAvatarFixture } from './avatar-attachments';
import { captureCanvas } from './pixi-capture';
import { importPickupFixtures } from './pickup-attachments';
import { Rectangle, type Container } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Projectile } from '../../src/game/core/types';
import { STARTER } from '../../src/game/data/catalog';
import { GameRenderer } from '../../src/game/render/pixi-renderer';
import { isDewdropShot, shotRadius } from '../../src/game/render/dewdrop-shots';
import { createProjectile } from '../../src/game/simulation/create-projectile';
import { createTank } from '../../src/game/simulation/tank';
import { World } from '../../src/game/simulation/world';

/**
 * Normal shots in the Dewdrop look, one frozen frame of six panels and a row of pickups, each on
 * the renderer's own water at the page's light: the Basic Cannon shot of both sides, other round
 * shots, two small sizes, shots at other headings, a faded shot, a control of a heavy shot and a
 * rocket (these two keep the classic drawing in both looks), and the three growth bubbles.
 * Honours `?look=` and `?light=`. The returned data names each panel and what is in it.
 */
export async function showProjectilesProof(pack: AssetPack, host: HTMLElement) {
  const world = new World([], [], 47),
    renderer = new GameRenderer(pack);
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  world.player = createTank(
    world.nextId(),
    { ...STARTER, parts: [{ ...STARTER.parts[0], type: 1003, radius: 22.5, x: 0, y: 0 }] },
    'player',
    0,
    0,
  );
  importAvatarFixture(world);
  const make = (options: Partial<Projectile>) =>
    createProjectile(world.nextId(), {
      owner: world.player.uid,
      enemy: false,
      kind: 'shell',
      symbol: 1721,
      x: 0,
      y: 0,
      angle: 0,
      speed: 0,
      damage: 1,
      ...options,
    });
  const panels: {
    label: string;
    shots: { symbol: number; kind: string; enemy: boolean; dewdrop: boolean; radius?: number }[];
  }[] = [];
  const sheet: { label: string; shots: Partial<Projectile>[] }[] = [
    {
      label: 'Basic Cannon · player / enemy',
      shots: [
        { x: -25, symbol: 1721 },
        { x: 25, symbol: 1721, enemy: true, angle: 180 },
      ],
    },
    {
      label: 'Pierce / leech / ricochet',
      shots: [
        { x: -40, symbol: 1728, kind: 'pierce' },
        { x: 0, symbol: 1813, kind: 'leech' },
        { x: 40, symbol: 1946, kind: 'ricochet' },
      ],
    },
    {
      label: 'Small shots · two sizes',
      shots: [
        { x: -30, artScale: 0.6 },
        { x: 0, artScale: 1 },
        { x: 35, artScale: 1.6, enemy: true },
      ],
    },
    {
      label: 'Headings 35 / 200 / -90',
      shots: [
        { x: -40, y: -8, angle: 35 },
        { x: 5, y: 8, angle: 200, enemy: true },
        { x: 40, y: 0, angle: -90 },
      ],
    },
    {
      label: 'Faded shots · alpha 1 / 0.5',
      shots: [
        { x: -25, artAlpha: 1 },
        { x: 25, artAlpha: 0.5 },
      ],
    },
    {
      label: 'Control, classic · heavy / rocket',
      shots: [
        { x: -30, artScale: 2.5, radius: 5 },
        { x: 30, kind: 'rocket', symbol: 2176 },
      ],
    },
  ];
  await renderer.init(host, DEFAULT_SETTINGS);
  const canvas = document.createElement('canvas');
  canvas.width = 550;
  canvas.height = 450;
  const ctx = canvas.getContext('2d')!;
  // Each panel is a crop of the stage: the renderer's own water with only the shots (or only the
  // pickups) on it, at the world light of the page. Both are in one picture, because the glow of
  // a drop adds light to the water behind it and a layer drawn alone has nothing to add to.
  const paint = (target: Container, label: string, x: number, y: number, w: number) => {
    for (const child of renderer.root.children) child.visible = child === target;
    renderer.mapArt.visible = renderer.screenEffects.visible = renderer.overlay.visible = false;
    // Panels are 112.5 px high: 120 x 49 field units for a half-width one.
    const width = 120 * (w / 275),
      from = renderer.projectiles.toGlobal({ x: -width / 2, y: -24.5 }),
      to = renderer.projectiles.toGlobal({ x: width / 2, y: 24.5 });
    const picture = captureCanvas(renderer.app.renderer, {
      target: renderer.app.stage,
      frame: new Rectangle(from.x, from.y, to.x - from.x, to.y - from.y),
      resolution: 4,
    }) as HTMLCanvasElement;
    ctx.drawImage(picture, x, y, w, 112.5);
    ctx.fillStyle = '#e7f7ff';
    ctx.font = '12px Arial';
    ctx.fillText(label, x + 8, y + 17);
  };
  try {
    for (const [index, panel] of sheet.entries()) {
      world.bullets = panel.shots.map((options) => make(options));
      for (const b of world.bullets) world.projectileTimelines.initialize(b);
      renderer.draw(world, DEFAULT_SETTINGS);
      paint(
        renderer.projectiles,
        panel.label,
        (index % 2) * 275,
        Math.floor(index / 2) * 112.5,
        275,
      );
      panels.push({
        label: panel.label,
        shots: world.bullets.map((b) => {
          const dewdrop = isDewdropShot(b);
          return {
            symbol: b.symbol,
            kind: b.kind,
            enemy: b.enemy,
            dewdrop,
            ...(dewdrop ? { radius: shotRadius(b) } : {}),
          };
        }),
      });
    }
    // The last row: the three growth bubbles, from the one worth 50 to the one worth 1.
    world.bullets = [];
    const growth = [-70, 0, 70].map((x, i) => ({
      uid: world.nextId(),
      x,
      y: 0,
      value: [50, 5, 1][i]!,
      vx: 0,
      vy: 0,
      rotation: 0,
      scattering: false,
      collected: false,
      forced: true,
      dead: false,
    }));
    world.pickups.push(...growth);
    importPickupFixtures(world);
    renderer.draw(world, DEFAULT_SETTINGS);
    paint(renderer.pickupArt, 'Pickups · 1820 / 1817 / 1816', 0, 337.5, 550);
    return { panels, pickups: growth.map((p) => p.value) };
  } finally {
    renderer.destroy();
    host.replaceChildren(canvas);
  }
}
