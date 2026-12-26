// Fixture page entry: one real combat frame with the game's own renderer and HUD.
// Bundled by capture.ts (not part of the game). Query:
//   light=0..1   pins the world light
//   layer=hud&bg=black|white   draws only the HUD layer on a flat background (to lift it out)
import '../../../../tools/fixtures/apply-light-motion-time';
import { AssetPack } from '../../../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../../../src/game/core/constants';
import type { Projectile, TankDesign } from '../../../../src/game/core/types';
import { AVATARS, ENEMIES, partById } from '../../../../src/game/data/catalog';
import { GameRenderer } from '../../../../src/game/render/pixi-renderer';
import { createProjectile } from '../../../../src/game/simulation/create-projectile';
import { createTank } from '../../../../src/game/simulation/tank';
import { World } from '../../../../src/game/simulation/world';
import { importActorFixtures } from '../../../../tools/fixtures/actor-attachments';
import { importAvatarFixture } from '../../../../tools/fixtures/avatar-attachments';
import { setFieldFixtureLayout } from '../../../../tools/fixtures/field-layout';

// The player stands at this point of the field (the field centre is (0, 0), its radius 423.75).
const OX = 150;
const OY = 80;
const byId = (id: string) => [...AVATARS, ...ENEMIES].find((d) => d.id === id) as TankDesign;
const FOES: [string, number, number][] = [
  ['E10000054', -150, -95],
  ['E10000053', 140, -110],
  ['E10000050', 165, 85],
  ['E10000048', -125, 105],
];

async function main() {
  const q = new URLSearchParams(location.search);
  const host = document.querySelector<HTMLDivElement>('#stage')!;
  const pack = await AssetPack.build();
  const world = new World([], [], 12);
  const renderer = new GameRenderer(pack);
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  world.player = createTank(world.nextId(), byId('A10000055'), 'player', OX, OY, undefined, undefined);
  importAvatarFixture(world);
  world.field.enemies = FOES.map(([id, x, y]) => createTank(world.nextId(), byId(id), 'enemy', x + OX, y + OY));
  const shot = (x: number, y: number, angle: number, enemy: boolean): Projectile =>
    createProjectile(world.nextId(), {
      owner: enemy ? world.field.enemies[0]!.uid : world.player.uid,
      enemy,
      kind: 'shell',
      symbol: 1721,
      x: x + OX,
      y: y + OY,
      angle,
      speed: 0,
      damage: 1,
    });
  world.bullets = [
    shot(40, -30, -35, false),
    shot(75, -55, -35, false),
    shot(-50, -45, 35, true),
    shot(100, 50, 190, true),
    shot(-60, 70, -60, true),
  ];
  for (const b of world.bullets) world.projectileTimelines.initialize(b);
  setFieldFixtureLayout(world);
  importActorFixtures(world);
  host.style.cssText = 'position:fixed;left:0;top:0;z-index:10;margin:0;width:550px;height:450px';
  await renderer.init(host, DEFAULT_SETTINGS);
  // The faint "SOAP TANK" lettering sits at every field centre; the renderer's own switch (as under
  // the pause screen) leaves it out.
  renderer.captionsHidden = true;
  if (q.get('layer') === 'hud') {
    const r = renderer as unknown as { mapArt: unknown; app: { stage: { children: { visible: boolean }[] }; renderer: { background: { color: number } } } };
    r.app.renderer.background.color = q.get('bg') === 'white' ? 0xffffff : 0x000000;
    for (const c of r.app.stage.children) c.visible = c === r.mapArt;
  }
  for (let i = 0; i < 3; i++) renderer.draw(world, DEFAULT_SETTINGS);
  // What the tanks are made of: bubbles and weapon symbols in tank units (x forward, y to the side).
  const tanks = [world.player, ...world.field.enemies].map((t) => ({
    id: t.design.id,
    name: t.design.name,
    side: t.side,
    x: t.x - OX,
    y: t.y - OY,
    parts: t.design.parts.map((p) => ({
      type: p.type,
      name: partById(p.type)?.name ?? '',
      x: p.x,
      y: p.y,
      r: p.radius * p.scale,
      rotation: p.rotation,
      weapon: p.type >= 2000,
    })),
  }));
  document.body.dataset.tanks = JSON.stringify(tanks);
  document.body.dataset.ready = '1';
}
main().catch((e) => {
  document.body.dataset.error = String(e?.stack ?? e);
});
