import { importActorFixtures } from './actor-attachments';
import { fixtureRenderer } from './fixture-renderer';
import { bytesOf, onStage, paintPanel, shotPicture, stageCrop } from './picture-pixels';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { STARTER } from '../../src/game/data/catalog';
import type { Projectile } from '../../src/game/core/types';
import { World, emptyInput } from '../../src/game/simulation/world';
import { createTank } from '../../src/game/simulation/tank';
import { overlaps } from '../../src/game/simulation/mines';
import { Rectangle } from 'pixi.js';

/** Production geometry distinguishes AABB contact from painted pixels; mine clocks run while paused. */
export async function showSeekerMineProof(pack: AssetPack, host: HTMLElement) {
  const world = new World([], [], 12),
    renderer = await fixtureRenderer(pack, host);
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  const owner = createTank(
    world.nextId(),
    { ...STARTER, avatar: false, speed: 0, life: 100, parts: [STARTER.parts[0]] },
    'enemy',
    -220,
    -180,
  );
  world.field.enemies = [owner];
  importActorFixtures(world);
  const make = (changes: Partial<Projectile> = {}): Projectile => ({
    uid: world.nextId(),
    owner: owner.uid,
    enemy: true,
    kind: 'seekerMine',
    symbol: 2178,
    x: 140,
    y: 20,
    angle: 0,
    heading: 0,
    speed: 4,
    damage: 7,
    radius: 2,
    age: 0,
    life: Infinity,
    explode: 0,
    targetId: null,
    hit: new Set(),
    dead: false,
    orbit: 0,
    ...changes,
  });
  const mine = make({ detonating: 1 });
  world.addBullet(mine);
  const incoming = make({
    owner: world.player.uid,
    enemy: false,
    kind: 'shell',
    symbol: 1721,
    x: 0,
    y: 0,
    speed: 0,
  });
  const mb = world.projectileBounds(mine),
    sb = world.projectileBounds(incoming);
  incoming.x = mb.x - sb.x - sb.width + 0.1;
  incoming.y = mb.y - sb.y - sb.height + 0.1;
  world.addBullet(incoming);
  const pixelContacts = [0, -2, 2].map((offset) =>
    pack.hitProjectile(incoming, mine.x + offset, mine.y),
  );
  const rectangleContact = overlaps(mb, world.projectileBounds(incoming));
  const canvas = document.createElement('canvas');
  canvas.width = 550;
  canvas.height = 450;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const galleryInk: number[] = [],
    controls: number[] = [];
  const zoom = new Rectangle(330, 190, 180, 100);
  const capture = (row: number) => {
    const picture = shotPicture(renderer, world, DEFAULT_SETTINGS, zoom);
    ctx.drawImage(stageCrop(renderer, new Rectangle(0, 0, 550, 450)), 0, row * 150, 550 / 3, 150);
    galleryInk.push(paintPanel(ctx, picture, 200, row * 150, 350, 150));
    controls.push(picture.control);
  };
  await renderer.settle(world);
  /** One mine by itself, within `reach` px of its own place. */
  const alone = (shot: Projectile, reach = 20) => {
    const bullets = world.bullets;
    world.bullets = [shot];
    const picture = shotPicture(
      renderer,
      world,
      DEFAULT_SETTINGS,
      onStage(renderer, new Rectangle(shot.x - reach, shot.y - reach, 2 * reach, 2 * reach)),
    );
    world.bullets = bullets;
    return picture;
  };
  /** The box of what a mine clearly changes in the picture, in half px; empty when it is not drawn. */
  const paintedBox = (shot: Projectile) => {
    const { shown, bare } = alone(shot, 40),
      a = bytesOf(shown),
      b = bytesOf(bare),
      box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < a.length; i += 4) {
      if ([0, 1, 2].every((c) => Math.abs(a[i + c]! - b[i + c]!) <= 40)) continue;
      const x = (i / 4) % shown.width,
        y = Math.floor(i / 4 / shown.width);
      box[0] = Math.min(box[0]!, x);
      box[1] = Math.min(box[1]!, y);
      box[2] = Math.max(box[2]!, x);
      box[3] = Math.max(box[3]!, y);
    }
    return box[2]! < 0 ? [] : box;
  };
  try {
    const mineInk = alone(mine).ink;
    capture(0);
    world.step(emptyInput());
    capture(1);
    const contact = {
      rectangleContact,
      pixelContacts,
      mineAlive: world.bullets.includes(mine),
      incomingAlive: world.bullets.includes(incoming),
      effects: world.effects.map((e) => e.symbol),
    };
    world.bullets = [];
    for (const effect of world.effects) world.effectEngine.discard(effect);
    world.mode = 'paused';
    const idle = make();
    world.addBullet(idle);
    const firstFrame = idle.artFrame;
    for (let i = 0; i < 5; i++) world.step(emptyInput());
    const pausedFrame = idle.artFrame;
    world.mineTimelines.arm(idle);
    for (let i = 0; i < 14; i++) world.step(emptyInput());
    const endFrame = idle.artFrame;
    for (let i = 0; i < 40; i++) world.step(emptyInput());
    const animation = {
      firstFrame,
      pausedFrame,
      endFrame,
      heldFrame: idle.artFrame,
      age: idle.age,
      x: idle.x,
      y: idle.y,
    };
    const ordinary = make({ kind: 'mine', symbol: 1792, x: 100 }),
      ally = make({ kind: 'mine', symbol: 2182, enemy: false, x: 180 });
    world.addBullet(ordinary);
    world.addBullet(ally);
    const advanceAllyTo = (frame: number) => {
      for (let i = 0; i < 32 && ally.artFrame !== frame; i++) world.step(emptyInput());
      if (ally.artFrame !== frame) throw new Error(`Ally mine never reached frame ${frame}`);
    };
    // The ally mine's art is empty on frames 7–15, then loops to frame 2; photoreal draws the mine
    // on all of them (decision 301). `box` is what it paints: left, top, right, bottom.
    advanceAllyTo(2);
    const allyLoop: { frame: number; emptyBounds: boolean; box: number[] }[] = [];
    for (let i = 0; i < 14; i++) {
      allyLoop.push({
        frame: ally.artFrame!,
        emptyBounds: !!world.projectileBounds(ally).empty,
        box: paintedBox(ally),
      });
      world.step(emptyInput());
    }
    capture(2);
    return {
      contact,
      animation,
      galleryInk,
      mineInk,
      controls,
      allyLoop,
      mineBounds: mb,
    };
  } finally {
    renderer.destroy();
    host.replaceChildren(canvas);
  }
}
