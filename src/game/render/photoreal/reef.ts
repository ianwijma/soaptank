// The photoreal test's background: "Reef to abyss" (decisions 176, 181, 184), drawn under the whole
// picture, inside and outside the arena. Five depth steps (A-1 shallow to A-5 abyss) are cross-faded
// by the world light, so the reef darkens smoothly on the way out and during a crossing.
//
// Each step is two pictures cut from our coral render: the key picture as a seamless tile, with a
// "reef strength" per texel in its alpha, and a small tile of the sand's caustics. Repeated as they
// are, the same coral would come back every few hundred pixels, so the shader lays triangle lattices
// over the floor and gives each lattice point its own random place in the tile (and, for the key,
// its own turn and a slight colour shift), blending the three around a pixel with the contrast kept
// (Heitz and Neyret 2018): no tile is seen twice in a row and none is mirrored.
//
// Outside the arenas the key shows whole, as full as the key picture. Inside, the reef thins toward
// the middle: a texel shows reef only where its strength is above a threshold that rises toward the
// arena's centre (`reefThreshold`), so mounds shrink into their ragged cores and break apart, and
// the middle keeps only loose small corals and rubble. Elsewhere the sand shows: large soft light
// and dark patches (value noise between the sand's two colours) with faint caustics on top. The reef
// keeps its place in the world (with a slight parallax: it lies below the arena), whatever the
// screen's size or the arena's.
//
// Cost per pixel of the half-resolution reef picture: 6 texture reads (3 key, 3 sand); 12 while two
// depth steps cross-fade (none in Efficiency Mode, which shows the nearest step alone).

import {
  Container,
  Geometry,
  GlProgram,
  ImageSource,
  Mesh,
  RenderTexture,
  Shader,
  Sprite,
  Texture,
  type Renderer,
  type TextureSource,
} from 'pixi.js';
import { fieldBaseRadius } from '../../core/field-radius';
import type { Field } from '../../core/types';
import { PHOTOREAL_ASSET_BASE, REEF_KEY_FILES } from './assets';
import { REEF_SAND_COLOURS, type ReefSandColours } from './reef-colours';
import {
  REEF_CELL,
  REEF_CELL_PIXELS,
  REEF_HASH_PERIOD,
  REEF_KEYS,
  REEF_THRESHOLD_STOPS,
  reefBlend,
  type Point,
} from './reef-keys';

/** The sand tiles, shallow first (the key tiles are `REEF_KEY_FILES`). */
export const REEF_SAND_FILES = Array.from({ length: REEF_KEYS }, (_, i) => `sand-${i}.webp`);

/** Arenas the shader thins the reef in: the two nearest are enough. */
const ARENAS = 2;
const f = (value: number) => value.toFixed(6);
const stops = REEF_THRESHOLD_STOPS;
const outside = stops[stops.length - 1]![1];

// The threshold curve of `reefThreshold`, unrolled.
const thresholdSource = stops
  .slice(1)
  .map(
    ([x1, y1], i) => `    t = mix(t, ${f(y1)}, smoothstep(${f(stops[i]![0])}, ${f(x1)}, share));`,
  )
  .join('\n');

// GLSL ES 3.00 (WebGL2): the fragment shader needs `textureGrad`, `dFdx` and integer hashing.
const vertex = `#version 300 es
in vec2 aPosition;
out vec2 vPos;
out vec2 vSt;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uSize;
uniform vec2 uOrigin;
void main() {
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vPos = aPosition * uSize;
    vSt = (vPos - uOrigin) / ${f(REEF_CELL_PIXELS)};
}`;

// Lattice: Mikkelsen's triangle grid (2022), in cells of the sand's lattice; the key's lattice is
// twice as wide. A lattice point's random numbers come from its index modulo the hash period (half
// of it for the key), so the picture is the same after a whole period (the origin is kept small by
// that, see `wrapReefOrigin`). The hash works on integers: the usual fract(sin(x) * 43758.5) breaks
// down on GPUs whose sine is coarse for large x, which gave neighbouring cells the same place in
// the tile and repeated the same corals a few dozen pixels apart.
const fragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 vPos;
in vec2 vSt;
out vec4 finalColor;
uniform sampler2D uSandA;
uniform sampler2D uSandB;
uniform sampler2D uKeyA;
uniform sampler2D uKeyB;
uniform vec3 uSandMeanA;
uniform vec3 uSandMeanB;
uniform vec3 uDarkA;
uniform vec3 uDarkB;
uniform vec3 uLightA;
uniform vec3 uLightB;
uniform vec3 uKeyMeanA;
uniform vec3 uKeyMeanB;
uniform vec2 uCaustics;
uniform float uMix;
uniform vec4 uArena[${ARENAS}];

// The caustics as a light network: the bright lines lifted more than the gaps are darkened.
vec3 network(vec3 c, float gain) { return gain * (c + 0.5 * max(c, 0.0)); }

vec4 hash4(vec2 v, float period, uint salt) {
    uvec4 u = uvec4(uvec2(ivec2(mod(v, period))), salt, 0x9e37u);
    u = u * 1664525u + 1013904223u;
    u.x += u.y * u.w; u.y += u.z * u.x; u.z += u.x * u.y; u.w += u.y * u.z;
    u ^= u >> 16u;
    u.x += u.y * u.w; u.y += u.z * u.x; u.z += u.x * u.y; u.w += u.y * u.z;
    return vec4(u >> 8u) * (1.0 / 16777216.0);
}
vec2 skew(vec2 st) { return vec2(st.x - st.y * 0.57735027, st.y * 1.15470054); }
vec2 pointOf(vec2 v) { return vec2(v.x + 0.5 * v.y, v.y * 0.8660254); }

// The triangle around st: its three corners and their (sharpened) weights.
void triangle(vec2 st, out vec2 v1, out vec2 v2, out vec2 v3, out vec3 w) {
    vec2 sk = skew(st);
    vec2 base = floor(sk);
    vec2 g = sk - base;
    float z = 1.0 - g.x - g.y;
    float s = step(0.0, -z);
    float s2 = 2.0 * s - 1.0;
    w = vec3(-z * s2, s - g.y * s2, s - g.x * s2);
    v1 = base + vec2(s, s);
    v2 = base + vec2(s, 1.0 - s);
    v3 = base + vec2(1.0 - s, s);
    w = w * w;
    w = w * w * w;
    w /= (w.x + w.y + w.z);
}

// Smooth value noise on the skewed lattice, period whole hash periods (cells of size 1).
float valueNoise(vec2 p, float period, uint salt) {
    vec2 i = floor(p);
    vec2 g = p - i;
    g = g * g * (3.0 - 2.0 * g);
    float a = hash4(i, period, salt).x;
    float b = hash4(i + vec2(1.0, 0.0), period, salt).x;
    float c = hash4(i + vec2(0.0, 1.0), period, salt).x;
    float d = hash4(i + vec2(1.0, 1.0), period, salt).x;
    return mix(mix(a, b, g.x), mix(c, d, g.x), g.y);
}

void main() {
    // --- sand: broad light and dark patches, faint caustics ---
    vec2 sk = skew(vSt);
    float patches = 0.65 * valueNoise(sk / 2.0, ${f(REEF_HASH_PERIOD / 2)}, 3u)
                  + 0.35 * valueNoise(sk / 0.8, ${f(REEF_HASH_PERIOD / 0.8)}, 4u);
    patches = smoothstep(0.15, 0.85, patches);
    vec2 v1, v2, v3;
    vec3 w;
    triangle(vSt, v1, v2, v3, w);
    float restore = inversesqrt(sqrt(dot(w, w)));
    vec2 su1 = (vSt - pointOf(v1)) * ${f(REEF_CELL)} + hash4(v1, ${f(REEF_HASH_PERIOD)}, 0u).xy;
    vec2 su2 = (vSt - pointOf(v2)) * ${f(REEF_CELL)} + hash4(v2, ${f(REEF_HASH_PERIOD)}, 0u).xy;
    vec2 su3 = (vSt - pointOf(v3)) * ${f(REEF_CELL)} + hash4(v3, ${f(REEF_HASH_PERIOD)}, 0u).xy;
    vec2 sgx = dFdx(vSt) * ${f(REEF_CELL)};
    vec2 sgy = dFdy(vSt) * ${f(REEF_CELL)};
    vec3 caustA = w.x * textureGrad(uSandA, su1, sgx, sgy).rgb + w.y * textureGrad(uSandA, su2, sgx, sgy).rgb
                + w.z * textureGrad(uSandA, su3, sgx, sgy).rgb - uSandMeanA;
    vec3 sand = mix(uDarkA, uLightA, patches) + network(restore * caustA, uCaustics.x);
    if (uMix > 0.0) {
        vec3 caustB = w.x * textureGrad(uSandB, su1, sgx, sgy).rgb + w.y * textureGrad(uSandB, su2, sgx, sgy).rgb
                    + w.z * textureGrad(uSandB, su3, sgx, sgy).rgb - uSandMeanB;
        sand = mix(sand, mix(uDarkB, uLightB, patches) + network(restore * caustB, uCaustics.y), uMix);
    }

    // --- reef: the key tile, each cell turned and tinted, with strength in alpha ---
    vec2 kst = vSt * 0.5;
    triangle(kst, v1, v2, v3, w);
    float krestore = inversesqrt(sqrt(dot(w, w)));
    vec2 kv[3] = vec2[3](v1, v2, v3);
    vec2 dkx = dFdx(kst) * ${f(REEF_CELL)};
    vec2 dky = dFdy(kst) * ${f(REEF_CELL)};
    vec4 keyA = vec4(0.0);
    vec3 keyB = vec3(0.0);
    vec3 tint = vec3(0.0);
    for (int i = 0; i < 3; i++) {
        vec4 h = hash4(kv[i], ${f(REEF_HASH_PERIOD / 2)}, 1u);
        vec4 g = hash4(kv[i], ${f(REEF_HASH_PERIOD / 2)}, 2u);
        float angle = h.z * 6.2831853;
        mat2 turn = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
        vec2 uv = turn * ((kst - pointOf(kv[i])) * ${f(REEF_CELL)}) + h.xy;
        vec2 gx = turn * dkx, gy = turn * dky;
        float wi = w[i];
        keyA += wi * (textureGrad(uKeyA, uv, gx, gy) - vec4(uKeyMeanA, 0.0));
        if (uMix > 0.0) keyB += wi * (textureGrad(uKeyB, uv, gx, gy).rgb - uKeyMeanB);
        // brightness and hue a little different per cell (reef only, not its sand)
        tint += wi * ((g.x - 0.5) * 0.2 + (g.yzw - 0.5) * 0.12);
    }
    vec3 reef = uKeyMeanA + keyA.rgb * krestore;
    if (uMix > 0.0) reef = mix(reef, uKeyMeanB + keyB * krestore, uMix);
    float strength = keyA.a;
    reef *= 1.0 + tint * smoothstep(0.1, 0.3, strength);

    // --- how much reef: full outside the arenas, thinning toward their middles ---
    float threshold = ${f(outside)};
    for (int i = 0; i < ${ARENAS}; i++) {
        vec4 arena = uArena[i];
        if (arena.z <= 0.0) continue;
        float share = length(vPos - arena.xy) / arena.z;
        float t = ${f(stops[0]![1])};
${thresholdSource}
        threshold = max(threshold, mix(${f(outside)}, t, arena.w));
    }
    // a soft edge: the reef's own blurred rim fades into the sand rather than being cut out
    float shown = smoothstep(threshold - 0.12, threshold + 0.06, strength);
    finalColor = vec4(clamp(mix(sand, reef, shown), 0.0, 1.0), 1.0);
}`;

/**
 * The reef is worked out at this share of the canvas's resolution and stretched over it: it is a
 * soft, pre-blurred picture, and its shader then costs a quarter.
 */
export const REEF_RENDER_SCALE = 0.5;

/** One depth step's pictures, as uploaded, and its colours. */
export interface ReefStep {
  sand: TextureSource;
  /** The key tile: reef and its sand, with the reef's strength in alpha. */
  coral: TextureSource;
  colours: ReefSandColours;
}

/** Fetches and decodes one picture, keeping its alpha straight (not premultiplied). */
async function loadReefPicture(file: string): Promise<ImageSource> {
  const response = await fetch(PHOTOREAL_ASSET_BASE + file);
  if (!response.ok) throw new Error(`photoreal: ${file} answered ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none' });
  return new ImageSource({
    resource: bitmap,
    alphaMode: 'no-premultiply-alpha',
    scaleMode: 'linear',
    mipmapFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    autoGenerateMipmaps: true,
  });
}

/** All five depth steps at once: the reef cross-fades between any two, so all stay resident. */
export async function loadReefSteps(): Promise<ReefStep[]> {
  const [sands, keys] = await Promise.all([
    Promise.all(REEF_SAND_FILES.map(loadReefPicture)),
    Promise.all(REEF_KEY_FILES.map(loadReefPicture)),
  ]);
  return sands.map((sand, i) => ({ sand, coral: keys[i]!, colours: REEF_SAND_COLOURS[i]! }));
}

/** A field as the renderer places its disc (see `PhotorealField`). */
interface ReefArena {
  field: Field;
  transform: { x: number; y: number; scale: number; alpha?: number };
}

const vec3 = () => ({ value: new Float32Array(3), type: 'vec3<f32>' as const });

export class ReefView {
  /** Goes under everything in the stage; placed over the visible area by `update`. */
  readonly root = new Container();
  private geometry = new Geometry({
    attributes: { aPosition: [0, 0, 1, 0, 1, 1, 0, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  private shader: Shader;
  private mesh: Mesh<Geometry, Shader>;
  /** The mesh's own root, rendered into `target`; not in the stage. */
  private offstage = new Container();
  private target: RenderTexture | null = null;
  private picture = new Sprite();
  private steps: readonly ReefStep[] = [];
  private shown: [number, number] = [-1, -1];

  constructor(private renderer: Renderer) {
    this.shader = new Shader({
      glProgram: GlProgram.from({
        vertex,
        fragment,
        name: 'photoreal-reef',
        preferredVertexPrecision: 'highp',
        preferredFragmentPrecision: 'highp',
      }),
      resources: {
        uSandA: Texture.EMPTY.source,
        uSandB: Texture.EMPTY.source,
        uKeyA: Texture.EMPTY.source,
        uKeyB: Texture.EMPTY.source,
        reefUniforms: {
          uSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
          uOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
          uSandMeanA: vec3(),
          uSandMeanB: vec3(),
          uDarkA: vec3(),
          uDarkB: vec3(),
          uLightA: vec3(),
          uLightB: vec3(),
          uKeyMeanA: vec3(),
          uKeyMeanB: vec3(),
          uCaustics: { value: new Float32Array(2), type: 'vec2<f32>' },
          uMix: { value: 0, type: 'f32' },
          uArena: { value: new Float32Array(4 * ARENAS), type: 'vec4<f32>', size: ARENAS },
        },
      },
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
    this.offstage.addChild(this.mesh);
    this.root.addChild(this.picture);
    this.root.visible = false;
  }

  /** The five depth steps, shallow first; until they are given nothing is drawn. */
  setKeys(steps: readonly ReefStep[]) {
    this.steps = steps;
    this.shown = [-1, -1];
  }

  get ready() {
    return this.steps.length > 0;
  }

  /**
   * The reef's picture of this frame (the half-resolution render texture) for the tank film to
   * refract; null until the reef is drawn. Use this rather than `root`'s children: the reef's
   * own structure may change.
   */
  get filmBackdrop(): RenderTexture | null {
    return this.root.visible ? this.target : null;
  }

  /**
   * Covers `view` (the visible area, in this layer's pixels), with the reef's origin at `origin`
   * in the same pixels, at world light `light`, thinning the reef toward the arenas' middles.
   */
  update(
    view: { rootX: number; rootY: number; width: number; height: number },
    origin: Point,
    light: number,
    efficient: boolean,
    arenas: readonly ReefArena[] = [],
  ) {
    if (!this.ready) return;
    this.root.visible = true;
    this.mesh.scale.set(view.width, view.height);
    const blend = reefBlend(light, efficient);
    const a = this.steps[blend.lower]!,
      b = this.steps[blend.upper]!;
    const resources = this.shader.resources;
    if (this.shown[0] !== blend.lower || this.shown[1] !== blend.upper) {
      resources.uSandA = a.sand;
      resources.uSandB = b.sand;
      resources.uKeyA = a.coral;
      resources.uKeyB = b.coral;
      this.shown = [blend.lower, blend.upper];
    }
    const uniforms = resources.reefUniforms.uniforms;
    (uniforms.uSize as Float32Array).set([view.width, view.height]);
    (uniforms.uOrigin as Float32Array).set([origin.x, origin.y]);
    for (const [suffix, step] of [
      ['A', a],
      ['B', b],
    ] as const) {
      (uniforms[`uSandMean${suffix}`] as Float32Array).set(step.colours.mean);
      (uniforms[`uDark${suffix}`] as Float32Array).set(step.colours.dark);
      (uniforms[`uLight${suffix}`] as Float32Array).set(step.colours.light);
      (uniforms[`uKeyMean${suffix}`] as Float32Array).set(step.colours.key);
    }
    (uniforms.uCaustics as Float32Array).set([a.colours.caustics, b.colours.caustics]);
    uniforms.uMix = blend.t;
    // the arenas nearest the middle of the view
    const cx = view.width / 2,
      cy = view.height / 2;
    const places = arenas
      .map(({ field, transform }) => ({
        x: view.rootX + transform.x,
        y: view.rootY + transform.y,
        radius: fieldBaseRadius(field) * transform.scale,
        alpha: transform.alpha ?? 1,
      }))
      .sort((p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy));
    const packed = uniforms.uArena as Float32Array;
    packed.fill(0);
    places.slice(0, ARENAS).forEach((p, i) => packed.set([p.x, p.y, p.radius, p.alpha], 4 * i));
    resources.reefUniforms.update();
    const resolution = this.renderer.resolution * REEF_RENDER_SCALE;
    if (!this.target) {
      this.target = RenderTexture.create({ width: view.width, height: view.height, resolution });
      this.picture.texture = this.target;
    } else if (
      this.target.width !== view.width ||
      this.target.height !== view.height ||
      this.target.source.resolution !== resolution
    )
      this.target.resize(view.width, view.height, resolution);
    this.renderer.render({ container: this.offstage, target: this.target, clear: true });
  }

  destroy() {
    this.root.destroy({ children: true });
    this.offstage.destroy({ children: true });
    this.target?.destroy(true);
    this.geometry.destroy(true);
    this.shader.destroy();
    for (const step of this.steps) {
      step.sand.destroy();
      step.coral.destroy();
    }
  }
}
