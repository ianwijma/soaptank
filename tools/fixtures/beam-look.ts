import { importAvatarFixture } from './avatar-attachments';
import { importActorFixtures } from './actor-attachments';
import { setFieldFixtureLayout } from './field-layout';
import { fixtureEnemy } from './fixture-enemy';
import { parseFixtureQuery } from './look';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { FxRecord, Tank } from '../../src/game/core/types';
import { FieldVisit } from '../../src/game/core/field-visit';
import { STARTER } from '../../src/game/data/catalog';
import type { GameRenderer } from '../../src/game/render/pixi-renderer';
import { fixtureRenderer, oldLookRenderer } from './fixture-renderer';
import { pinRenderTime } from '../../src/game/render/render-clock';
import { fieldLight } from '../../src/game/render/world-light-source';
import { createTank } from '../../src/game/simulation/tank';
import { World, emptyInput } from '../../src/game/simulation/world';

/**
 * What each beam paints: the screen with the beams against the screen without them. For every
 * beam, the changed pixels across it at four places of its length (`along`), how many px past its
 * end the last changed pixel is (`last`, -1 for none, looked for up to 80 px), and the mean colour
 * of what changed strongly around its middle.
 */
function beamPaint(renderer: GameRenderer, world: World) {
  const { width, height } = renderer.app.screen;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const read = () => {
    renderer.draw(world, DEFAULT_SETTINGS);
    context.drawImage(renderer.app.canvas, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  };
  const bullets = world.bullets,
    beams = bullets.filter((b) => b.kind === 'beam' || b.kind === 'healBeam');
  world.bullets = bullets.filter((b) => !beams.includes(b));
  const bare = read(),
    again = read();
  world.bullets = bullets;
  const shown = read();
  const layer = renderer.projectiles.children[0];
  return beams.map((b) => {
    const angle = (b.angle * Math.PI) / 180,
      length = b.beamLength ?? 0,
      from = layer.toGlobal({ x: b.x, y: b.y }),
      to = layer.toGlobal({
        x: b.x + Math.cos(angle) * length,
        y: b.y + Math.sin(angle) * length,
      }),
      size = Math.hypot(to.x - from.x, to.y - from.y),
      ux = (to.x - from.x) / size,
      uy = (to.y - from.y) / size;
    /** The pixel `along` px from the emitter and `across` px to the side; -1 off the screen. */
    const at = (along: number, across: number) => {
      const x = Math.round(from.x + ux * along - uy * across),
        y = Math.round(from.y + uy * along + ux * across);
      return x < 0 || y < 0 || x >= width || y >= height ? -1 : (y * width + x) * 4;
    };
    const differs = (a: Uint8ClampedArray, i: number) =>
      Math.abs(a[i] - bare[i]) +
        Math.abs(a[i + 1] - bare[i + 1]) +
        Math.abs(a[i + 2] - bare[i + 2]) >
      12;
    const count = (a: Uint8ClampedArray, along: readonly number[], half: number) => {
      let found = 0;
      for (const d of along)
        for (let s = -half; s <= half; s++) {
          const i = at(d, s);
          if (i >= 0 && differs(a, i)) found++;
        }
      return found;
    };
    const past = Array.from({ length: 81 }, (_, i) => size + i),
      rgb = [0, 0, 0];
    let strong = 0;
    for (let d = size * 0.3; d <= size * 0.7; d++)
      for (let s = -4; s <= 4; s++) {
        const i = at(d, s);
        if (i < 0 || !differs(shown, i)) continue;
        for (let c = 0; c < 3; c++) rgb[c] += shown[i + c];
        strong++;
      }
    return {
      kind: b.kind,
      // The beam to the wall leaves the screen: only the places on it are measured.
      along: [0.25, 0.5, 0.75, 0.9]
        .filter((u) => at(size * u, 0) >= 0)
        .map((u) => count(shown, [size * u], 8)),
      last: past.findLastIndex((d) => count(shown, [d], 8) > 0),
      control: count(again, past, 8),
      rgb: rgb.map((v) => v / Math.max(1, strong)),
    };
  });
}

/** The renderer's own count of what the beam view shows; null until the beam view exists. */
type BeamStats = () => { beams: number; ropes: number; splash: boolean } | null;

/**
 * One field with three beams at a readable size: a damage beam in contact with an enemy about 240
 * px away (the splash), a second damage beam that reaches the wall and hits nothing, and a heal
 * beam from a healer to a wounded ally. Photoreal, unless the address names a `?look=` (the old
 * looks' own tests). Honours `?light=`. The world is stepped to a state where both the damage and
 * the heal beam touched on the last step, the render clock is pinned and the picture is drawn a
 * few times on it, then everything stops: the capture is the same every run. `unmount` releases
 * the clock and the renderer.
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
  let renderer: GameRenderer;
  // Old look only: goes with step 14. A `?look=` asks for Classic's line or the drop beam.
  const oldLook = new URLSearchParams(location.search).has('look');
  if (oldLook) renderer = await oldLookRenderer(pack, host);
  else {
    const photoreal = await fixtureRenderer(pack, host);
    // Before the first step: a draw empties the FX records.
    await photoreal.settle(world);
    renderer = photoreal;
  }
  const fire = { ...emptyInput(), fire: true },
    isBeam = (kind: string) => kind === 'beam' || kind === 'healBeam';
  // The FX buffer is peeked at, not drained: the renderer's first draw must still receive the
  // contact records of the last step.
  const buffer = () => (world as unknown as { fx: FxRecord[] }).fx;
  const contactOn = (tank: Tank) =>
    buffer().some((r) => r.kind === 'beam' && r.tankId === tank.uid);
  // Step until all three beams exist and the damage beam and the heal beam both touched on the
  // very step just taken (the contact records of one step are drawn together).
  let frames = 0,
    contact = false;
  const stepToContact = (limit: number) => {
    contact = false;
    for (let i = 0; i < limit && !contact; i++) {
      // Drained before every step: the buffer then holds only the last step's records, which is
      // what the contact check reads and what the renderer's next draw receives.
      world.drainFx();
      world.step(fire);
      frames++;
      contact =
        world.bullets.filter((b) => isBeam(b.kind)).length >= 3 &&
        contactOn(target) &&
        contactOn(patient);
    }
  };
  stepToContact(240);
  // A frozen render clock makes every capture the same. The picture is rendered at three pinned
  // times, each right after a sim step with both beams touching (the drained records carry the
  // contact), so the splash rings are caught mid-life.
  const FRAME_MS = [2000, 2160, 2320];
  for (let f = 0; f < FRAME_MS.length; f++) {
    if (f > 0) stepToContact(8);
    pinRenderTime(FRAME_MS[f]);
    if (f < FRAME_MS.length - 1) renderer.draw(world, DEFAULT_SETTINGS);
  }
  // The headings of the damage beams that touched the target on that step.
  const touching = buffer()
    .filter((r) => r.kind === 'beam' && r.tankId === target.uid)
    .map((r) => r.angle);
  const healing = contactOn(patient);
  renderer.draw(world, DEFAULT_SETTINGS);
  // Field points in stage px: the shot layer carries the field's transform and the view's.
  const shotLayer = renderer.projectiles.children[0];
  const toStage = (x: number, y: number) => {
    const p = shotLayer.toGlobal({ x, y });
    return { x: p.x, y: p.y };
  };
  const stats = () => {
    const read = (renderer as unknown as { beamStats?: BeamStats }).beamStats;
    return read ? read.call(renderer) : null;
  };
  const proof = {
    photoreal: !oldLook,
    look: query.look,
    light: query.light ?? fieldLight(world),
    beams: world.bullets.filter((b) => isBeam(b.kind)).length,
    contact,
    frames,
    beamView: stats(),
    // The beams, for the pixel checks: start and end in stage px, and whether the beam touches.
    shots: world.bullets
      .filter((b) => isBeam(b.kind))
      .map((b) => {
        const length = b.beamLength ?? 0,
          rad = (b.angle * Math.PI) / 180;
        return {
          kind: b.kind,
          start: toStage(b.x, b.y),
          end: toStage(b.x + Math.cos(rad) * length, b.y + Math.sin(rad) * length),
          touching:
            b.kind === 'healBeam'
              ? healing
              : touching.some((angle) => Math.abs(angle - b.angle) < 0.01),
        };
      }),
    stage: { width: renderer.app.screen.width, height: renderer.app.screen.height },
    paint: oldLook ? [] : beamPaint(renderer, world),
    // Where the touched tanks stand, in stage px: a beam's end must lie on its tank.
    contacts: { beam: toStage(target.x, target.y), healBeam: toStage(patient.x, patient.y) },
  };
  return {
    proof,
    unmount: () => {
      pinRenderTime(null);
      renderer.destroy();
    },
  };
}
