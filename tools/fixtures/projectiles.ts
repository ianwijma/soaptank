import { importAvatarFixture } from './avatar-attachments';
import { captureCanvas } from './pixi-capture';
import { importPickupFixtures } from './pickup-attachments';
import { Rectangle, type Container } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Projectile } from '../../src/game/core/types';
import { STARTER } from '../../src/game/data/catalog';
import { GameRenderer } from '../../src/game/render/pixi-renderer';
import { drawsAsDrops, shotRadius } from '../../src/game/render/dewdrop-shots';
import { createProjectile } from '../../src/game/simulation/create-projectile';
import { createTank } from '../../src/game/simulation/tank';
import { World } from '../../src/game/simulation/world';

const WIDTH = 1280;
const HEIGHT = 800;
const COLUMNS = 5;
const ROWS = 6;
const CELL_W = WIDTH / COLUMNS;
const CELL_H = HEIGHT / ROWS;
/** Field units across one cell: the cell's picture is magnified about 3 times. */
const VIEW_W = 80;
const VIEW_H = (VIEW_W * CELL_H) / CELL_W;

type Cell = {
  label: string;
  shots: Partial<Projectile>[];
  /** Moves the shots along a path over `frames` drawn frames, so their trails exist. */
  path?: (shots: Projectile[], step: number) => void;
  frames?: number;
};

/** A player shot on the left and an enemy shot on the right, of one weapon. */
const pair = (label: string, options: Partial<Projectile>): Cell => ({
  label,
  shots: [
    { x: -20, ...options },
    { x: 20, angle: 180, enemy: true, ...options },
  ],
});

const CELLS: Cell[] = [
  pair('Basic Cannon 2001 · player / enemy', {}),
  {
    label: 'Pierce 2009 / leech 2011 / ricochet 2016',
    shots: [
      { x: -26, symbol: 1728, kind: 'pierce' },
      { x: 0, symbol: 1813, kind: 'leech' },
      { x: 26, symbol: 1946, kind: 'ricochet' },
    ],
  },
  {
    label: 'Pierce ellipse at 0 / 35 / 90 degrees',
    shots: [
      { x: -26, symbol: 1728, kind: 'pierce', angle: 0 },
      { x: 0, symbol: 1728, kind: 'pierce', angle: 35 },
      { x: 26, symbol: 1728, kind: 'pierce', angle: 90 },
    ],
  },
  {
    label: 'Small shots · three sizes',
    shots: [
      { x: -26, artScale: 0.6 },
      { x: 0, artScale: 1 },
      { x: 26, artScale: 1.6, enemy: true },
    ],
  },
  {
    label: 'Faded shots · alpha 1 / 0.5',
    shots: [
      { x: -20, artAlpha: 1 },
      { x: 20, artAlpha: 0.5, enemy: true },
    ],
  },
  {
    label: 'Control, classic · heavy 2002',
    shots: [{ x: 0, artScale: 2.5, radius: 5 }],
  },
  pair('Rocket 3015', { kind: 'rocket', symbol: 2176 }),
  pair('Rocket 4020', { kind: 'rocket', symbol: 2177 }),
  pair('Seeker 3009', { kind: 'seeker', symbol: 1827 }),
  pair('Seeker 4002', { kind: 'seeker', symbol: 1809 }),
  pair('Mine 4009', { kind: 'mine', symbol: 1792 }),
  pair('Seeker mine 4021', { kind: 'seekerMine', symbol: 2178 }),
  pair('Orbital 4010', { kind: 'orbital', symbol: 1807 }),
  pair('Sapper 4012', { kind: 'sapper', symbol: 1831 }),
  pair('Flak 5004', { kind: 'flak', symbol: 2031 }),
  pair('Grow 2015', { kind: 'grow', symbol: 1943 }),
  pair('Infect 3013', { kind: 'infect', symbol: 15, status: 'infect' }),
  pair('Whip 3014', { kind: 'whip', symbol: 2036, artScale: 1.25 }),
  pair('Star 3005', { kind: 'star', symbol: 1811, artScale: 1.7 }),
  pair('Symbol 13 · weapon 4018', { symbol: 13 }),
  pair('Turret', { kind: 'turret', build: 5 }),
  pair('Spinner 4019', { kind: 'spin', symbol: 2033 }),
  {
    label: 'Trail · ricochet that just bounced',
    shots: [{ x: -34, y: -9, symbol: 1946, kind: 'ricochet', angle: 20 }],
    frames: 8,
    path: ([b], step) => {
      // Right and down to x = -2, then back to the left and down.
      const out = step < 5;
      b.x = out ? -30 + step * 8 : -30 + 4 * 8 - (step - 4) * 6;
      b.y = -12 + step * 3;
      b.angle = out ? 20 : 160;
    },
  },
  {
    label: 'Trail · seeker that curved',
    shots: [{ x: -34, y: -16, symbol: 1827, kind: 'seeker', angle: 0 }],
    frames: 12,
    path: ([b], step) => {
      let x = -34,
        y = -16,
        a = 0;
      for (let i = 0; i < step; i++) {
        x += 5 * Math.cos((a * Math.PI) / 180);
        y += 5 * Math.sin((a * Math.PI) / 180);
        a += 6;
      }
      b.x = x;
      b.y = y;
      b.angle = a;
    },
  },
];

/**
 * Normal and shaped shots in the Dewdrop look: a grid of cells, each on the renderer's own water
 * at the page's light. The Basic Cannon shot of both sides, other round and elliptic shots, small
 * and faded shots, every shaped shot (rockets, seekers, mines, orbitals, sapper, flak, grow,
 * infect, whip, star, symbol 13, turret, spinner) as player and enemy, two trail cases fed
 * several frames, the growth bubbles, and one heavy shot (its own look is the `heavy-shot`
 * fixture). Honours `?look=` and `?light=`. The returned data names each cell and what is in it.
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
  const cells: {
    label: string;
    shots: { symbol: number; kind: string; enemy: boolean; dewdrop: boolean; radius?: number }[];
  }[] = [];
  host.style.cssText = `position:fixed;left:0;top:0;z-index:10;margin:0;width:${WIDTH}px;height:${HEIGHT}px`;
  await renderer.init(host, DEFAULT_SETTINGS);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.style.cssText = `position:absolute;left:0;top:0;width:${WIDTH}px;height:${HEIGHT}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b1620';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  // Each cell is a crop of the stage: the renderer's own water with only the shots (or only the
  // pickups) on it, at the world light of the page. Both are in one picture, because the glow of
  // a drop adds light to the water behind it and a layer drawn alone has nothing to add to.
  const paint = (target: Container, label: string, index: number) => {
    for (const child of renderer.root.children) child.visible = child === target;
    renderer.mapArt.visible = renderer.screenEffects.visible = renderer.overlay.visible = false;
    const from = renderer.projectiles.toGlobal({ x: -VIEW_W / 2, y: -VIEW_H / 2 }),
      to = renderer.projectiles.toGlobal({ x: VIEW_W / 2, y: VIEW_H / 2 });
    const picture = captureCanvas(renderer.app.renderer, {
      target: renderer.app.stage,
      frame: new Rectangle(from.x, from.y, to.x - from.x, to.y - from.y),
      resolution: 4,
    }) as HTMLCanvasElement;
    const x = (index % COLUMNS) * CELL_W,
      y = Math.floor(index / COLUMNS) * CELL_H;
    ctx.drawImage(picture, x, y, CELL_W - 1, CELL_H - 1);
    // White with a dark edge: it reads on the light water and on the dark.
    ctx.font = '11px Arial';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(4,20,36,0.8)';
    ctx.strokeText(label, x + 6, y + 13);
    ctx.fillStyle = '#f2fbff';
    ctx.fillText(label, x + 6, y + 13);
  };
  try {
    for (const [index, cell] of CELLS.entries()) {
      world.bullets = cell.shots.map((options) => make(options));
      for (const b of world.bullets) world.projectileTimelines.initialize(b);
      // The trail cases are fed their path frame by frame, so the renderer has a past to show.
      for (let step = 0; step <= (cell.frames ?? 0); step++) {
        cell.path?.(world.bullets, step);
        renderer.draw(world, DEFAULT_SETTINGS);
      }
      if (!cell.frames) renderer.draw(world, DEFAULT_SETTINGS);
      paint(renderer.projectiles, cell.label, index);
      cells.push({
        label: cell.label,
        shots: world.bullets.map((b) => {
          const dewdrop = drawsAsDrops(b);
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
    // The growth bubbles, from the one worth 50 to the one worth 1.
    world.bullets = [];
    const growth = [-24, 0, 24].map((x, i) => ({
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
    paint(renderer.pickupArt, 'Pickups · 1820 / 1817 / 1816', CELLS.length);
    return { cells, pickups: growth.map((p) => p.value) };
  } finally {
    renderer.destroy();
    host.replaceChildren(canvas);
  }
}
