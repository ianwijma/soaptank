import { importAvatarFixture } from './avatar-attachments';
import { importActorFixtures } from './actor-attachments';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { STARTER } from '../../src/game/data/catalog';
import { fixtureRenderer } from './fixture-renderer';
import { changedPixels } from './picture-pixels';
import { createProjectile } from '../../src/game/simulation/create-projectile';
import { createTank } from '../../src/game/simulation/tank';
import { fixtureEnemy } from './fixture-enemy';
import { World, emptyInput } from '../../src/game/simulation/world';

/** Real shell/primary/field dispatch with production asset contact and beam painting. */
export async function showBeamContracts(pack: AssetPack, host: HTMLElement) {
  const world = new World([], [], 31),
    body = { ...STARTER.parts[0], type: 1003, x: 0, y: 0, radius: 22.5, scale: 1 },
    design = { ...STARTER, avatar: false, speed: 0, life: 100, reward: 0, parts: [body] };
  world.player = createTank(
    world.nextId(),
    {
      ...STARTER,
      parts: [body, { ...STARTER.parts[1], type: 2017, x: 0, y: 0 }],
    },
    'player',
    0,
    0,
    50,
    40,
  );
  importAvatarFixture(world);
  world.field.cleared = false;
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  // A fixed emitter isolates the shared grid from the separate mounted-matrix check.
  world.muzzle = () => ({ x: 0, y: 0 });
  const victim = fixtureEnemy(world.nextId(), design, 50, 0, 100, 1),
    healthy = fixtureEnemy(world.nextId(), design, 100, 0);
  world.field.enemies = [victim, healthy];
  importActorFixtures(world);
  importActorFixtures(world);
  world.addBullet(
    createProjectile(world.nextId(), {
      owner: world.player.uid,
      enemy: false,
      kind: 'shell',
      symbol: 1721,
      x: 50,
      y: 0,
      angle: 0,
      speed: 0,
      damage: 1,
    }),
  );
  world.fireGun(world.player, world.player.guns[0], emptyInput());
  const beam = world.bullets.find((bullet) => bullet.kind === 'beam')!,
    samples: number[] = [];
  // Sampling wraps the World's own default and is taken off again before the carrier steps.
  const defaultHitTest = world.hitTest;
  world.hitTest = (tank, x, y) => {
    if (tank === healthy && victim.dead) samples.push(x);
    return defaultHitTest(tank, x, y);
  };
  const renderer = await fixtureRenderer(pack, host);
  await renderer.settle(world, { ...DEFAULT_SETTINGS, shake: false });
  const gallery = document.createElement('canvas');
  gallery.width = 550;
  gallery.height = 450;
  const context = gallery.getContext('2d')!,
    snapshots = [];
  const sample = document.createElement('canvas');
  sample.width = 550;
  sample.height = 450;
  const pixels = sample.getContext('2d', { willReadFrequently: true })!;
  const read = () => {
    renderer.draw(world, { ...DEFAULT_SETTINGS, shake: false });
    pixels.clearRect(0, 0, 550, 450);
    pixels.drawImage(renderer.app.canvas, 0, 0);
    return pixels.getImageData(0, 0, 550, 450).data;
  };
  try {
    for (let frame = 0; frame < 2; frame++) {
      samples.length = 0;
      world.step({ ...emptyInput(), fire: true });
      const first = samples[0],
        before = read(),
        bullets = world.bullets;
      world.bullets = [];
      const without = read(),
        beamPixels = changedPixels(before, without),
        // The same scene drawn again: what the photoreal picture moves by itself.
        control = changedPixels(without, read());
      world.bullets = bullets;
      read();
      context.drawImage(renderer.app.canvas, 0, frame * 225, 550, 225);
      context.fillStyle = '#fff';
      context.font = '12px Arial';
      context.fillText(
        frame
          ? 'Next Run: queued enemy detached'
          : 'Shell then beam: empty enemy still shifts grid',
        8,
        frame * 225 + 18,
      );
      snapshots.push({
        first,
        beamLength: beam.beamLength,
        contactFrames: beam.contactFrames,
        life: healthy.life,
        rawCount: world.field.enemies.length,
        victimDead: victim.dead,
        victimEmpty: victim.displayChildren.length === 0,
        victimParent: world.actorParents.hasParent(victim),
        beamPixels,
        control,
        speed: beam.speed,
      });
    }
  } finally {
    renderer.destroy();
  }
  // A carrier-only enemy is a supported design. The excluded first raw
  // actor has no carrier refs, so filtered[0]'s real carrier pixels take damage.
  world.hitTest = defaultHitTest;
  world.stopPrimaryFire();
  const excluded = fixtureEnemy(world.nextId(), design, -100, 0),
    carrier = fixtureEnemy(
      world.nextId(),
      {
        ...design,
        parts: [{ ...STARTER.parts[1], type: 4013, x: 0, y: 0, scale: 1 }],
      },
      100,
      0,
    );
  world.field.enemies = [excluded, carrier];
  importActorFixtures(world);
  importActorFixtures(world);
  for (let i = 0; i < 2; i++) world.step({ ...emptyInput(), fire: true });
  const carrierProof = {
    life: carrier.life,
    dead: carrier.dead,
    mounts: carrier.guns.length,
    excludedLife: excluded.life,
    seekers: world.bullets.filter((bullet) => bullet.kind === 'seeker').length,
  };
  host.replaceChildren(gallery);
  return { snapshots, carrier: carrierProof };
}
