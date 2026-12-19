import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProjectileKind } from '../src/game/core/types';
import {
  FRAME_WRAP,
  ShotBatch,
  type ShotInput,
  type ShotPlace,
} from '../src/game/render/photoreal/shot-pack';
import {
  MAX_SPECIAL,
  MAX_WHIP_SAMPLES,
  SPECIAL_FLOATS,
  SpecialBatch,
} from '../src/game/render/photoreal/special-pack';
import { SHOT_FRAGMENT } from '../src/game/render/photoreal/shot-shader-source';
import {
  SPECIAL_FRAGMENT,
  SPECIAL_VERTEX,
} from '../src/game/render/photoreal/special-shader-source';
import {
  SHOT_LOOK,
  SPECIAL_CABLE,
  SPECIAL_LOOK,
  SPECIAL_TETHER,
  shotAngle,
  type SpecialKind,
} from '../src/game/render/photoreal/shots-map';

const PLACE: ShotPlace = { x: 100, y: 50, scale: 2 };
const SPECIAL = (Object.keys(SPECIAL_LOOK) as SpecialKind[]).sort();
const shot = (kind: ProjectileKind, over: Partial<ShotInput> = {}): ShotInput => ({
  uid: 1,
  enemy: false,
  kind,
  radius: 2,
  angle: 90,
  x: 10,
  y: 20,
  ...over,
});
/** The floats of instance `i`. */
const at = (batch: SpecialBatch, i: number) =>
  Array.from(batch.data.slice(i * SPECIAL_FLOATS, (i + 1) * SPECIAL_FLOATS));

test('the layer takes all 14 special kinds and leaves no kind as today', () => {
  expect(SPECIAL).toHaveLength(14);
  const batch = new ShotBatch();
  batch.begin();
  for (const kind of SPECIAL)
    expect(batch.add(PLACE, shot(kind), undefined, 0.5, { whip: [{ x: 0, y: 0 }] })).toBe(true);
  // A shot on its own is one instance; a whip with one sample is a bead.
  expect(batch.special.count).toBe(14);
  expect(batch.bodies).toBe(0);
  expect(batch.wakes).toBe(0);
  expect(batch.light).toBe(0.5);
  for (const kind of Object.keys(SHOT_LOOK) as ProjectileKind[])
    expect(SHOT_LOOK[kind]).not.toBe('today');
});

test('an instance holds the place, unit, angle, side, object number and alpha', () => {
  const batch = new SpecialBatch();
  batch.begin();
  batch.add({ ...PLACE, alpha: 0.5 }, shot('buster', { enemy: true, artAlpha: 0.5 }), undefined);
  const d = at(batch, 0);
  expect(d[0]).toBe(100 + 10 * 2);
  expect(d[1]).toBe(50 + 20 * 2);
  expect(d[2]).toBe(SPECIAL_LOOK.buster.radius);
  expect(d[3]).toBeCloseTo(shotAngle(90), 5);
  expect(d[4]).toBe(1);
  expect(d[5]).toBe(SPECIAL_LOOK.buster.id);
  expect(d[6]).toBeCloseTo(0.25, 5);
});

test('the smoothed place and heading win over the rules; round kinds stay upright', () => {
  const batch = new SpecialBatch();
  batch.begin();
  const moved = { x: 12, y: 22, angles: [180] };
  batch.add(PLACE, shot('turret'), moved);
  batch.add(PLACE, shot('mine'), moved);
  expect(at(batch, 0)[0]).toBe(100 + 12 * 2);
  expect(at(batch, 0)[3]).toBeCloseTo(Math.PI, 5);
  expect(at(batch, 1)[3]).toBe(0);
});

test('a beam reaches its beam length from the emitter, scaled to the layer', () => {
  const batch = new SpecialBatch();
  batch.begin();
  batch.add(PLACE, shot('beam', { beamLength: 100 }), undefined);
  batch.add(PLACE, shot('healBeam', { beamLength: 40 }), undefined);
  const beam = at(batch, 0),
    heal = at(batch, 1);
  const unit = SPECIAL_LOOK.beam.radius;
  // texel 2: behind, ahead, across, reach (all in units of the emitter)
  expect(beam[11]).toBeCloseTo((100 * 2) / unit, 5);
  expect(beam[9]).toBeGreaterThan(beam[11]!);
  expect(heal[11]).toBeCloseTo((40 * 2) / unit, 5);
  expect(beam[5]).toBe(SPECIAL_LOOK.beam.id);
  expect(heal[5]).toBe(SPECIAL_LOOK.healBeam.id);
  // No length yet (a beam that has just started): no light, the emitter only.
  batch.add(PLACE, shot('beam'), undefined);
  expect(at(batch, 2)[11]).toBe(0);
});

test('a growing bubble is drawn as large as it has grown', () => {
  const batch = new SpecialBatch();
  batch.begin();
  batch.add(PLACE, shot('grow', { artScale: 1 }), undefined);
  batch.add(PLACE, shot('grow', { artScale: 2 }), undefined);
  batch.add(PLACE, shot('grow'), undefined);
  expect(at(batch, 1)[2]).toBeCloseTo(2 * at(batch, 0)[2]!, 5);
  expect(at(batch, 2)[2]).toBe(at(batch, 0)[2]!);
  expect(at(batch, 1)[7]).toBe(2);
});

test('a turret is its body and, with an owner, a tether to it; its build reaches the shader', () => {
  const batch = new SpecialBatch();
  batch.begin();
  expect(batch.add(PLACE, shot('turret', { build: 3 }), undefined)).toBe(true);
  expect(batch.count).toBe(1);
  expect(at(batch, 0)[7]).toBe(3);
  batch.begin();
  batch.add(PLACE, shot('turret'), undefined, { tether: { x: 10, y: 20 + 30 } });
  expect(batch.count).toBe(2);
  const tether = at(batch, 0),
    body = at(batch, 1);
  expect(tether[5]).toBe(SPECIAL_TETHER);
  expect(tether[0]).toBe(body[0]!);
  expect(tether[1]).toBe(body[1]!);
  // The owner is 30 field pixels straight down: the tether points down and is 60 layer pixels long.
  expect(tether[3]).toBeCloseTo(Math.PI / 2, 5);
  expect(tether[9]).toBeCloseTo(60, 4);
  expect(body[5]).toBe(SPECIAL_LOOK.turret.id);
  // A turret without a build number is a fresh one (1).
  expect(body[7]).toBe(1);
});

test('a whip is a cable between neighbouring samples and a bead on each, the tip glowing', () => {
  const batch = new SpecialBatch();
  batch.begin();
  const whip = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 20, y: 10 },
    { x: 30, y: 10 },
  ];
  expect(batch.add(PLACE, shot('whip'), undefined, { whip })).toBe(true);
  expect(batch.count).toBe(3 + 4);
  for (let i = 0; i < 3; i++) expect(at(batch, i)[5]).toBe(SPECIAL_CABLE);
  for (let i = 3; i < 7; i++) expect(at(batch, i)[5]).toBe(SPECIAL_LOOK.whip.id);
  // The first cable runs from sample 0 to sample 1: 10 field pixels, 20 layer pixels.
  expect(at(batch, 0)[0]).toBe(100);
  expect(at(batch, 0)[3]).toBeCloseTo(0, 5);
  expect(at(batch, 0)[9]! * at(batch, 0)[2]!).toBeCloseTo(20, 4);
  expect(at(batch, 3)[7]).toBe(0);
  expect(at(batch, 6)[7]).toBe(1);
  // A whip with no samples draws nothing and is still taken (today's look draws nothing either).
  batch.begin();
  expect(batch.add(PLACE, shot('whip'), undefined)).toBe(true);
  expect(batch.count).toBe(0);
});

test('a long whip is cut at the sample limit', () => {
  const batch = new SpecialBatch();
  batch.begin();
  const whip = Array.from({ length: MAX_WHIP_SAMPLES + 30 }, (_, i) => ({ x: i, y: 0 }));
  batch.add(PLACE, shot('whip'), undefined, { whip });
  expect(batch.count).toBe(MAX_WHIP_SAMPLES - 1 + MAX_WHIP_SAMPLES);
});

test('the batch refuses shots that are not special, and one that does not fit whole', () => {
  const batch = new SpecialBatch();
  batch.begin();
  expect(batch.add(PLACE, shot('shell'), undefined)).toBe(false);
  expect(batch.add(PLACE, shot('rocket'), undefined)).toBe(false);
  expect(batch.count).toBe(0);
  for (let i = 0; i < MAX_SPECIAL - 1; i++)
    expect(batch.add(PLACE, shot('mine'), undefined)).toBe(true);
  // One place is left: a turret with a tether needs two, so it keeps today's look entirely.
  expect(batch.add(PLACE, shot('turret'), undefined, { tether: { x: 0, y: 0 } })).toBe(false);
  expect(batch.count).toBe(MAX_SPECIAL - 1);
  expect(batch.add(PLACE, shot('turret'), undefined)).toBe(true);
  expect(batch.add(PLACE, shot('mine'), undefined)).toBe(false);
  expect(batch.count).toBe(MAX_SPECIAL);
});

test('packing does not change the shot', () => {
  const batch = new SpecialBatch();
  batch.begin();
  const b = shot('turret', { build: 2 });
  const copy = { ...b };
  batch.add(PLACE, b, { x: 1, y: 2, angles: [3] }, { tether: { x: 5, y: 6 } });
  expect(b).toEqual(copy);
});

test('the array fits the texture the layer makes', () => {
  expect(new SpecialBatch().data.length).toBe(MAX_SPECIAL * SPECIAL_FLOATS);
  expect(SPECIAL_FLOATS).toBe(12);
});

test('every object and the slugs get the side-colour halo in the same quad (decision 226)', () => {
  // One halo sd per object number, and the halo is composited under the object, not dimmed by the light.
  expect(SPECIAL_FRAGMENT).toContain('float haloSd(int k, vec2 p)');
  expect(SPECIAL_FRAGMENT).toContain('vec4(gTr * halo * 0.85, halo * 0.4)');
  for (let k = 0; k <= 13; k++) expect(SPECIAL_FRAGMENT).toContain(`k == ${k}`);
  // The quad grows by the halo reach (about one unit), except for the tether.
  expect(SPECIAL_VERTEX).toContain('float halo = kind == 14 ? 0.0 : 1.0;');
  expect(SHOT_FRAGMENT).toContain('exp(-(outD * outD) / 0.16)');
  expect(SHOT_FRAGMENT).toContain('tracer * halo * 0.85, halo * 0.4');
  // A thin rim light in the side colour on the slug's silhouette.
  expect(SHOT_FRAGMENT).toContain('float rim =');
});

test('the shader has a look for every object and reads the three texels', () => {
  expect(SPECIAL_VERTEX).toContain('#version 300 es');
  for (const texel of [0, 1, 2])
    expect(SPECIAL_VERTEX).toContain(`texelFetch(uData, ivec2(${texel}, id), 0)`);
  expect(SPECIAL_FRAGMENT).toContain('uniform vec4 uLook;');
  expect(SPECIAL_FRAGMENT).toContain('finalColor');
  // One branch per object number, 0 to 14, and the last (cable) is the fall-through.
  for (let k = 0; k <= 14; k++) expect(SPECIAL_FRAGMENT).toContain(`k == ${k}) o = `);
  expect(SPECIAL_FRAGMENT).toContain('else o = kCable(p);');
  for (const name of [
    'kMine',
    'kSeekerMine',
    'kSapper',
    'kGrow',
    'kPush',
    'kBeam',
    'kBead',
    'kBuster',
    'kFlak',
    'kApocalypse',
    'kSingularity',
    'kTurret',
    'kBuilder',
    'kTether',
    'kCable',
  ])
    expect(SPECIAL_FRAGMENT).toContain(`vec4 ${name}(`);
  // The side colours are the tracers' (decision 211).
  expect(SPECIAL_FRAGMENT).toContain('vec3(0.24, 0.61, 1.0)');
  expect(SPECIAL_FRAGMENT).toContain('vec3(1.0, 0.37, 0.69)');
  // The object numbers the batch writes are the ones the branches use.
  const ids = SPECIAL.map((kind) => SPECIAL_LOOK[kind].id).sort((a, b) => a - b);
  expect(ids[ids.length - 1]).toBe(13);
  // GLSL ES 3.00 reserved words must not be used as names.
  for (const source of [SPECIAL_VERTEX, SPECIAL_FRAGMENT])
    expect(source).not.toMatch(/\b(half|packed|sample|common|input|output|filter)\b\s*[=;(]/);
});

test('a specular term never takes the power of an unbounded dot (the black line by the beam)', () => {
  // A beam's quad is long: far from the lens `sphereN` is no unit vector, `dot(n, h)` grows with the
  // distance, `pow(dot, 60)` overflows to inf and inf times zero coverage is NaN (a black line along
  // the beam on some GPUs). Every highlight clamps the dot to 1, so no `pow(max(dot(` is left.
  expect(SPECIAL_FRAGMENT).not.toMatch(/pow\(\s*max\(\s*dot\(/);
  const powers = SPECIAL_FRAGMENT.match(/pow\(clamp\(dot\(n, h\), 0\.0, 1\.0\), (\d+)\.0\)/g) ?? [];
  expect(powers.length).toBe(3);
  // The lens (also the beam's emitter) is one of them.
  expect(SPECIAL_FRAGMENT).toMatch(
    /vec4 lens\([^)]*\) \{[^}]*pow\(clamp\(dot\(n, h\), 0\.0, 1\.0\), 60\.0\)/,
  );
});

test('the beam carries its side and heal kind to the shader (decision 241)', () => {
  const batch = new SpecialBatch();
  batch.begin();
  batch.add(PLACE, shot('beam', { beamLength: 80 }), undefined);
  batch.add(PLACE, shot('beam', { enemy: true, beamLength: 80 }), undefined);
  batch.add(PLACE, shot('healBeam', { enemy: true, beamLength: 80 }), undefined);
  // texel 1: side in [4], object number in [5]
  expect([at(batch, 0)[4], at(batch, 0)[5]]).toEqual([0, SPECIAL_LOOK.beam.id]);
  expect([at(batch, 1)[4], at(batch, 1)[5]]).toEqual([1, SPECIAL_LOOK.beam.id]);
  expect(at(batch, 2)[5]).toBe(SPECIAL_LOOK.healBeam.id);
  // The shader colours by side and makes the heal beam green for either side.
  expect(SPECIAL_FRAGMENT).toContain('vec3 hc = gTr;');
  expect(SPECIAL_FRAGMENT).toContain('if (int(vB.y + 0.5) == 6) gTr = vec3(0.25, 1.0, 0.5);');
});

test('the frame counter advances once per drawn frame and wraps (decision 241)', () => {
  const batch = new ShotBatch();
  expect(batch.frame).toBe(0);
  for (let i = 1; i <= 5; i++) {
    batch.begin();
    expect(batch.frame).toBe(i);
  }
  // Drawing shots does not advance it.
  batch.add(PLACE, shot('beam', { beamLength: 50 }), undefined, 1);
  expect(batch.frame).toBe(5);
  batch.frame = FRAME_WRAP - 1;
  batch.begin();
  expect(batch.frame).toBe(0);
  expect(SPECIAL_FRAGMENT).toContain('uniform float uFrame;');
  const layer = readFileSync(
    join(import.meta.dir, '../src/game/render/photoreal/shot-layer.ts'),
    'utf8',
  );
  expect(layer).toContain('this.batch.frame');
});

test('a beam quad grows only for its burst; the reach is unchanged (decision 241)', () => {
  const batch = new SpecialBatch();
  batch.begin();
  batch.add(PLACE, shot('beam', { beamLength: 100 }), undefined);
  const beam = at(batch, 0);
  const unit = SPECIAL_LOOK.beam.radius;
  expect(beam[11]).toBeCloseTo((100 * 2) / unit, 5);
  // ahead = 0.6 + reach, as before; the burst room is added by the vertex shader (30 px).
  expect(beam[9]).toBeCloseTo(0.6 + beam[11]!, 5);
  expect(SPECIAL_VERTEX).toContain('ahead = max(halo, 30.0 / (pxu * unit))');
  expect(SPECIAL_VERTEX).toContain('hy = max(hy, 30.0 / (pxu * unit))');
  expect(SPECIAL_VERTEX).toContain('x1 = c.y + pad + ahead');
});

test('the beam shader has the coloured core, bubble stream and bounded burst (decision 241)', () => {
  for (const name of ['beamLight', 'beamBubbles', 'beamBurst', 'bubbleDot'])
    expect(SPECIAL_FRAGMENT).toContain(`vec4 ${name}(`);
  // A thin white-hot centre of about one pixel, and a darker saturated edge.
  expect(SPECIAL_FRAGMENT).toContain('exp(-sq(dpx / 0.5))');
  expect(SPECIAL_FRAGMENT).toContain('pm(col * 0.5,');
  // Loops are bounded: two bubble layers, at most 8 burst bubbles, one cell lookup per layer.
  const loops = SPECIAL_FRAGMENT.match(/for \(int \w+ = 0; \w+ < (\d+); \w+\+\+\)/g) ?? [];
  const bounds = loops.map((l) => Number(l.match(/< (\d+)/)![1]));
  expect(bounds.sort()).toEqual([2, 8]);
  expect(SPECIAL_FRAGMENT).not.toMatch(/while\s*\(/);
  // The animation reads the frame counter, not a clock.
  expect(SPECIAL_FRAGMENT).toMatch(/drift = uFrame \* speed;/);
  expect(SPECIAL_FRAGMENT).not.toMatch(/uTime|Date\.now/);
});

test('the special files do not import the simulation', () => {
  const dir = join(import.meta.dir, '../src/game/render/photoreal');
  for (const file of ['special-pack.ts', 'special-shader-source.ts']) {
    expect(readFileSync(join(dir, file), 'utf8')).not.toMatch(/from '[^']*simulation/);
  }
});
