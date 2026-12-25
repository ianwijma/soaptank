import { setFieldFixtureLayout } from './field-layout';
import { importActorFixtures } from './actor-attachments';
import { Application } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { STARTER } from '../../src/game/data/catalog';
import { shieldClipFrame } from '../../src/game/core/shield-art';
import { photorealTanks } from './photoreal-tanks';
import { ArtTextures } from '../../src/game/render/art-textures';
import { createTank } from '../../src/game/simulation/tank';
import { createProjectile } from '../../src/game/simulation/create-projectile';
import { World, emptyInput } from '../../src/game/simulation/world';
import { FieldVisit } from '../../src/game/core/field-visit';

/** The turret's owner-Run latch, removed hit children, and independently stopped protection clips. */
export async function showTurretProtection(pack: AssetPack, host: HTMLElement) {
  const app = new Application(),
    textures = new ArtTextures(),
    world = new World([], [], 76);
  await app.init({
    width: 250,
    height: 150,
    resolution: 2,
    backgroundAlpha: 0,
    autoStart: false,
    preference: 'webgl',
    preserveDrawingBuffer: true,
  });
  host.appendChild(app.canvas);
  const sheet = document.createElement('canvas');
  sheet.width = 550;
  sheet.height = 720;
  sheet.style.height = host.style.height = '720px';
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = '#0b3c5a';
  ctx.fillRect(0, 0, 550, 540);
  const tank = createTank(
    world.nextId(),
    {
      ...STARTER,
      avatar: false,
      life: 100,
      speed: 0,
      parts: [
        { ...STARTER.parts[0], type: 1003, x: -25, y: 0, scale: 1, radius: 22.5 },
        { ...STARTER.parts[1], type: 4032, key: 'launcher', x: 25, y: 0, scale: 1 },
      ],
    },
    'enemy',
    120,
    100,
  );
  world.field.enemies = [tank];
  importActorFixtures(world);
  importActorFixtures(world);
  world.hitTest = () => false;
  const rig = await photorealTanks(app, pack, textures);
  const gun = tank.guns[0],
    view = rig.view(tank.design, world.poses);
  gun.counter = -1000;
  view.container.position.set(125, 75);
  await rig.ready(tank.design);
  const panels: {
    label: string;
    clips: unknown[];
    painted: string[];
    domes: number[];
    bubbles: number;
    sprites: number;
    shield: number;
  }[] = [];
  const capture = (label: string) => {
    const frame = rig.draw([view, tank]);
    const i = panels.length,
      x = (i % 2) * 275,
      y = Math.floor(i / 2) * 180;
    ctx.drawImage(app.canvas, x, y, 275, 160);
    ctx.fillStyle = '#e7f7ff';
    ctx.font = '12px Arial';
    ctx.fillText(label, x + 6, y + 175);
    panels.push({
      label,
      shield: tank.shield,
      clips: tank.shieldClips.map((clip) => ({ ...clip, frame: shieldClipFrame(clip) })),
      // The children themselves are hidden: the dome draws what the view hands it.
      painted: view.container.children
        .filter((child) => child.label?.startsWith('shield-'))
        .map((child) => child.label),
      domes: frame.domes.map((dome) => dome.radius),
      bubbles: frame.bubbles,
      sprites: frame.sprites,
    });
  };
  const tick = (n: number) => {
    for (let i = 0; i < n; i++) world.step(emptyInput());
  };
  const spawn = () => {
    world.fireGun(tank, gun, emptyInput());
    const turret = world.bullets.at(-1)!;
    turret.build = 4;
    turret.stopped = true;
    turret.x = tank.x + 100;
    turret.y = tank.y;
    return turret;
  };
  const hit = (x: number, y: number) =>
    world.damage(
      tank,
      1,
      createProjectile(world.nextId(), {
        owner: -1,
        enemy: false,
        kind: 'shell',
        symbol: 1723,
        x: tank.x + x,
        y: tank.y + y,
        angle: 0,
        speed: 0,
        damage: 1,
      }),
    );
  try {
    const first = spawn();
    tick(1);
    hit(-50, 0);
    tick(3);
    capture('First turret · impact on current hit');
    const oldHit = tank.shieldHitClip!,
      firstFilm = gun.shieldFilm!;
    world.removeBullet(first, 'leave');
    tank.status.jam = 3;
    tick(2);
    capture('Turret removed · jam holds protection');
    tick(1);
    capture('Owner resumes · film removed, hit retained');
    spawn();
    tick(1);
    hit(0, 50);
    capture('Rebuild · new pair beside old impact');
    const removedFilm = !view.container.children.some((child) => child.label === firstFilm.key);
    world.pause();
    tick(8);
    capture('Paused · both impacts advance independently');
    tick(100);
    capture('Still paused · film25 and hit16 stay stopped');
    world.resume();
    const original = world.field,
      originalRuntime = world.runtimeFor(original);
    const mature = gun.turretRefs![0];
    world.field.cleared = false;
    world.fieldVisit = new FieldVisit();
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
    world.player.x = world.transit!.target.x;
    world.player.y = world.transit!.target.y;
    setFieldFixtureLayout(world);
    tick(1);
    world.jump({ x: -1, y: 0 });
    gun.counter = 79;
    world.hitSoundTimer = 7;
    const age = tank.artAge;
    tick(3);
    const cached = {
      targetIsAvatar: gun.turretTarget === world.player,
      oldLayerRetainsTurret: originalRuntime.bullets.includes(mature),
      physicalParent: world.hasBulletParent(mature),
      absentFromCurrent: !world.bullets.includes(mature),
      counter: gun.counter,
      soundTimer: world.hitSoundTimer,
      artAdvance: tank.artAge - age,
      shield: tank.shield,
    };
    capture('Cached return · target read abort, shield retained');
    return {
      panels,
      removedFilm,
      oldKey: oldHit.key,
      currentKey: tank.shieldHitClip!.key,
      films: tank.shieldClips.filter((clip) => clip.kind === 'film').length,
      cached,
    };
  } finally {
    view.destroy();
    rig.destroy();
    app.destroy({ removeView: true }, { children: true });
    textures.destroy();
    host.replaceChildren(sheet);
  }
}
