import { importAvatarFixture } from './avatar-attachments';
import { importActorFixtures } from './actor-attachments';
import { setFieldFixtureLayout } from './field-layout';
import { fixtureEnemy } from './fixture-enemy';
import { parseFixtureQuery } from './look';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { FxRecord } from '../../src/game/core/types';
import { FieldVisit } from '../../src/game/core/field-visit';
import { ENEMIES, STARTER } from '../../src/game/data/catalog';
import { HIT_MS } from '../../src/game/render/fx/hit-sequence';
import { GameRenderer } from '../../src/game/render/pixi-renderer';
import { pinRenderTime } from '../../src/game/render/render-clock';
import { fieldLight } from '../../src/game/render/world-light-source';
import { createTank } from '../../src/game/simulation/tank';
import { createProjectile } from '../../src/game/simulation/create-projectile';
import { World, emptyInput } from '../../src/game/simulation/world';

/** The enemy that is struck: Horned Tank, twelve parts. */
const TARGET_ID = 'E10000051';
/** How much bigger than life the tank is drawn: the struck part reads in a 550x450 stage. */
const ZOOM = 3;
/** Heading of the shot in degrees (a little downward, so the fan is not on the axis). */
const SHOT_ANGLE = 20;

/**
 * One enemy tank, a player bullet placed to hit one of its bubble parts on the next step, FX on.
 * `?age=0|0.25|0.5|0.75` (default 0) picks the frame of the hit sequence: contact, squash,
 * blow-off, pop ring. The world is stepped until the hit, the render clock is pinned at the hit
 * and the first draw takes in the record, then the clock moves to `age * HIT_MS` later and the
 * picture is drawn again: the capture is the same every run. Honours `?look=` and `?light=`.
 */
export async function showHitEffect(pack: AssetPack, host: HTMLElement) {
  const query = parseFixtureQuery(location.search),
    raw = Number(new URLSearchParams(location.search).get('age')),
    age = Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 0,
    design = ENEMIES.find((d) => d.id === TARGET_ID)!,
    world = new World([], [], 50);
  world.player = createTank(
    world.nextId(),
    { ...STARTER, parts: [STARTER.parts[0]] },
    'player',
    -40,
    0,
    50,
    50,
  );
  world.player.guns = [];
  importAvatarFixture(world);
  world.fxEnabled = true;
  world.field.cleared = false;
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  world.fieldVisit = new FieldVisit();
  // The target outlives the run and stands still: the same tank in every capture.
  const target = fixtureEnemy(
    world.nextId(),
    {
      ...design,
      speed: 0,
      life: 100,
      reward: 0,
      // The field's zoom is not a picture control; the parts are enlarged instead.
      parts: design.parts.map((p) => ({
        ...p,
        x: p.x * ZOOM,
        y: p.y * ZOOM,
        scale: p.scale * ZOOM,
      })),
    },
    70,
    0,
    100,
  );
  target.guns = [];
  world.field.enemies = [target];
  importActorFixtures(world);
  setFieldFixtureLayout(world);
  const renderer = new GameRenderer(pack);
  await renderer.init(host, DEFAULT_SETTINGS);
  // One draw first, so the tank has its view when the hit record comes in.
  pinRenderTime(1000);
  renderer.draw(world, DEFAULT_SETTINGS);
  // The struck part: the biggest body part, hit at a point its shape covers.
  const bodies = target.design.parts.filter((p) => p.type < 2000),
    part = bodies.reduce((best, p) => (p.radius * p.scale > best.radius * best.scale ? p : best));
  let spot = { x: target.x + part.x, y: target.y + part.y };
  const reach = Math.ceil(part.radius * part.scale);
  search: for (let r = 0; r <= reach; r += 2)
    for (let a = 0; a < 360; a += 20) {
      const x = target.x + part.x + Math.cos((a * Math.PI) / 180) * r,
        y = target.y + part.y + Math.sin((a * Math.PI) / 180) * r;
      if (world.hitPart(target, part, x, y)) {
        spot = { x, y };
        break search;
      }
    }
  const toRad = (SHOT_ANGLE * Math.PI) / 180;
  world.addBullet(
    createProjectile(world.nextId(), {
      owner: world.player.uid,
      enemy: false,
      kind: 'shell',
      symbol: 1717,
      x: spot.x - Math.cos(toRad) * 3,
      y: spot.y - Math.sin(toRad) * 3,
      angle: SHOT_ANGLE,
      speed: 6,
      // Enough that the tank degrades: its outermost bubble is blown off with the hit.
      damage: 3,
    }),
  );
  // The FX buffer is peeked at, not drained: the renderer's draw must receive the hit record.
  const buffer = () => (world as unknown as { fx: FxRecord[] }).fx;
  let frames = 0,
    hit: FxRecord | undefined,
    records: FxRecord[] = [];
  for (let i = 0; i < 20 && !hit; i++) {
    world.drainFx();
    world.step(emptyInput());
    frames++;
    records = buffer().slice();
    hit = records.find((r) => r.kind === 'hit' && r.tankId === target.uid);
  }
  // The title lettering that sits under the tank is hidden.
  renderer.captionsHidden = true;
  // The first draw takes the hit in at the pinned time; the second is the frame asked for.
  pinRenderTime(2000);
  renderer.draw(world, DEFAULT_SETTINGS);
  pinRenderTime(2000 + age * HIT_MS);
  renderer.draw(world, DEFAULT_SETTINGS);
  const proof = {
    look: query.look,
    light: query.light ?? fieldLight(world),
    age,
    frames,
    kinds: records.map((r) => `${r.kind}:${r.part}`),
    hit: hit ? { part: hit.part, angle: hit.angle, x: hit.x, y: hit.y } : null,
    stage: { width: renderer.app.screen.width, height: renderer.app.screen.height },
  };
  return {
    proof,
    unmount: () => {
      pinRenderTime(null);
      renderer.destroy();
    },
  };
}
