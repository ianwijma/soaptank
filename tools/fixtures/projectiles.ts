import { importAvatarFixture } from './avatar-attachments';
import { captureCanvas } from './pixi-capture';
import { Rectangle } from 'pixi.js';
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
 * Normal shots in the Dewdrop look, one frozen frame of six panels on a plain world: the Basic
 * Cannon shot of both sides, other round shots, two small sizes, shots at other headings, a faded
 * shot, and a control of a heavy shot and a rocket (these two keep the classic drawing in both
 * looks). Honours `?look=` and `?light=`. The returned data names each panel and what is in it.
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
  ctx.fillStyle = '#0b3c5a';
  ctx.fillRect(0, 0, 550, 450);
  try {
    for (const [index, panel] of sheet.entries()) {
      world.bullets = panel.shots.map((options) => make(options));
      for (const b of world.bullets) world.projectileTimelines.initialize(b);
      renderer.draw(world, DEFAULT_SETTINGS);
      const frame = captureCanvas(renderer.app.renderer, {
        target: renderer.projectiles,
        frame: new Rectangle(-60, -32.7, 120, 65.4),
        resolution: 4,
      }) as HTMLCanvasElement;
      const x = (index % 2) * 275,
        y = Math.floor(index / 2) * 150;
      ctx.drawImage(frame, x, y, 275, 150);
      ctx.fillStyle = '#e7f7ff';
      ctx.font = '12px Arial';
      ctx.fillText(panel.label, x + 8, y + 17);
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
    return { panels };
  } finally {
    renderer.destroy();
    host.replaceChildren(canvas);
  }
}
