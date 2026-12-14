import { importAvatarFixture } from './avatar-attachments';
import { importActorFixtures } from './actor-attachments';
import { setFieldFixtureLayout } from './field-layout';
import { fixtureEnemy } from './fixture-enemy';
import { parseFixtureQuery } from './look';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { FieldVisit } from '../../src/game/core/field-visit';
import { STARTER } from '../../src/game/data/catalog';
import { GameRenderer } from '../../src/game/render/pixi-renderer';
import { fieldLight } from '../../src/game/render/world-light-source';
import { createTank } from '../../src/game/simulation/tank';
import { World, emptyInput } from '../../src/game/simulation/world';

/** The renderer's own count of what the beam view shows; null until the beam view exists. */
type BeamStats = () => { beams: number; ropes: number; splash: boolean } | null;

/**
 * One field with three beams at a readable size: a damage beam in contact with an enemy about 240
 * px away (the splash), a second damage beam that reaches the wall and hits nothing, and a heal
 * beam from a healer to a wounded ally. Honours `?look=` and `?light=`. The world keeps stepping
 * (the fire button held) and the renderer keeps drawing after the fixture returns, so the picture
 * moves the way it does in play; the returned proof is taken once the beams exist and the damage
 * beam is in contact.
 */
export async function showBeamLook(pack: AssetPack, host: HTMLElement) {
  const query = parseFixtureQuery(location.search),
    body = { ...STARTER.parts[0], type: 1003, x: 0, y: 0, radius: 22.5, scale: 1 },
    base = { ...STARTER, avatar: false, speed: 0, life: 100, reward: 0, parts: [body] },
    weapon = { ...STARTER.parts[1], type: 2017, x: 0, y: 0 },
    world = new World([], [], 50);
  world.player = createTank(
    world.nextId(),
    {
      ...STARTER,
      parts: [body, weapon, { ...weapon, key: 'beam-look-second', rotation: -50 }],
    },
    'player',
    -110,
    70,
    50,
    40,
  );
  importAvatarFixture(world);
  world.fxEnabled = true;
  world.field.cleared = false;
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  world.fieldVisit = new FieldVisit();
  // The target outlives the run: the beam stays in contact for as long as the picture is shown.
  const target = fixtureEnemy(world.nextId(), base, 130, 70, 1e6),
    healer = createTank(
      world.nextId(),
      { ...base, parts: [body, { ...STARTER.parts[1], type: 6002, x: 0, y: 0, scale: 1 }] },
      'enemy',
      -240,
      190,
    ),
    patient = createTank(world.nextId(), base, 'enemy', -20, 190, 100, 50);
  world.field.enemies = [target, healer, patient];
  importActorFixtures(world);
  setFieldFixtureLayout(world);
  const renderer = new GameRenderer(pack);
  await renderer.init(host, DEFAULT_SETTINGS);
  const fire = { ...emptyInput(), fire: true },
    isBeam = (kind: string) => kind === 'beam' || kind === 'healBeam';
  // The contact flag alternates 1/0 with the beam's tick, so contact is "seen at least once".
  let frames = 0,
    everInContact = false;
  const tick = () => {
    world.step(fire);
    frames++;
    everInContact ||= world.bullets.some((b) => b.kind === 'beam' && (b.contactFrames ?? 0) > 0);
  };
  // Run until all three beams exist and the damage beam has touched the target.
  for (let i = 0; i < 120; i++) {
    tick();
    if (world.bullets.filter((b) => isBeam(b.kind)).length >= 3 && everInContact) break;
  }
  // The flag alternates 1/0, so the first picture is drawn on a tick that has contact.
  for (
    let i = 0;
    i < 4 && !world.bullets.some((b) => b.kind === 'beam' && (b.contactFrames ?? 0) > 0);
    i++
  )
    tick();
  renderer.draw(world, DEFAULT_SETTINGS);
  const stats = () => {
    const read = (renderer as unknown as { beamStats?: BeamStats }).beamStats;
    return read ? read.call(renderer) : null;
  };
  const proof = {
    look: query.look,
    light: query.light ?? fieldLight(world),
    beams: world.bullets.filter((b) => isBeam(b.kind)).length,
    contact: everInContact,
    frames,
    beamView: stats(),
  };
  // Keep the world stepping and drawing so the picture is alive for the compare tool and the eye.
  const loop = () => {
    if (!renderer.app.canvas.isConnected) return;
    tick();
    renderer.draw(world, DEFAULT_SETTINGS);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return proof;
}
