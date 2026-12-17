// The photoreal test's background: "Reef to abyss" (decisions 176, 181, 184), drawn under the whole
// picture, inside and outside the arena. Five depth steps (A-1 shallow to A-5 abyss) are cross-faded
// by the world light, so the reef darkens smoothly on the way out and during a crossing.
//
// Each step is one picture cut from our coral render, the key picture as a seamless tile; one mask
// tile shared by all steps holds per texel the reef's strength, its height above the sand and the
// sand's own detail. Repeated as they are, the same coral would come back every few hundred pixels,
// so the shader lays a triangle lattice over the floor and gives each lattice point its own random
// place in the tile, turn and slight colour shift, blending the three around a pixel with the
// contrast kept (Heitz and Neyret 2018): no tile is seen twice in a row and none is mirrored.
//
// Outside the arenas the key shows whole, as full as the key picture. Inside, the reef thins toward
// the middle: a texel shows reef only where its strength is above a threshold that rises toward the
// arena's centre (`reefThreshold`). Each mound has one strength, so mounds fade out whole, the
// weakest first, and their edges stay the render's own outline; the middle is clear sand. The sand
// is made here: large soft light and dark patches (value noise between the sand's two colours) with
// the tile's sand detail on top. The reef keeps its place in the world (with a slight parallax: it
// lies below the arena), whatever the screen's size or the arena's.
//
// Depth and live light (round 5): the mounds' height lifts them toward the camera (texels higher up
// are looked up nearer the view's centre, as a camera above sees them), moving caustics play over
// sand and reef, slow light rays slant through the water, two layers of drifting particles float
// between the reef and the arena at their own parallax, and a faint haze drifts over the sand. The
// light's movement stops in Efficiency Mode and with reduced motion.
//
// Cost per pixel: 6 texture reads (3 mask, 3 key); 9 while two depth steps cross-fade (Efficiency
// Mode shows the nearest step alone), against 6 and 12 before round 5. The caustics, rays and
// particles are arithmetic only (13 small hashes).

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
  REEF_PARALLAX,
  REEF_THRESHOLD_STOPS,
  reefBlend,
  type Point,
} from './reef-keys';

/** The mask tile shared by all depth steps: R strength, G height, B sand detail. */
export const REEF_MASK_FILE = 'reef-mask.webp';

/** Arenas the shader thins the reef in: the two nearest are enough. */
const ARENAS = 2;
const f = (value: number) => value.toFixed(6);
const stops = REEF_THRESHOLD_STOPS;
const outside = stops[stops.length - 1]![1];

/**
 * How far a texel at full height (the mask's 1, about a metre above the sand) is pushed away from
 * the view's centre, as a share of its distance from it: a tall mound slides about 15 stage pixels
 * against the sand at a desktop's edge.
 */
const LIFT = 0.025;
/** How strongly the sand's own detail (ripples, grit) shows. */
const SAND_DETAIL = 0.45;
/** Caustic cells per sand lattice cell (in skewed lattice units, so they repeat with it). */
const CAUSTIC_CELLS = 3;
/** The particle layers: cell size in stage pixels and parallax (the floor's is `REEF_PARALLAX`). */
const SNOW = [
  { cell: 64, parallax: 1.2, size: 1.7, salt: 11 },
  { cell: 38, parallax: 1.02, size: 1.0, salt: 12 },
] as const;
/** Animation time wraps after this many seconds (a full number of every cycle used below). */
const TIME_WRAP = 3600;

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

const snowSource = SNOW.map(
  ({ cell, parallax, size, salt }) =>
    `    flake = max(flake, snow(vPos - uDrift * ${f(parallax)} + vec2(0.0, uTime * ${f(cell * 0.09)}), ${f(cell)}, ${f(size)}, ${salt}u));`,
).join('\n');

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
uniform sampler2D uMask;
uniform sampler2D uKeyA;
uniform sampler2D uKeyB;
uniform vec3 uDarkA;
uniform vec3 uDarkB;
uniform vec3 uLightA;
uniform vec3 uLightB;
uniform vec3 uKeyMeanA;
uniform vec3 uKeyMeanB;
uniform vec2 uCaustics;
uniform float uMix;
uniform vec4 uArena[${ARENAS}];
uniform vec2 uCentre;
uniform vec2 uDrift;
uniform float uTime;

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

// A cheap hash for the live light (one round; its patterns are small and need no more).
vec4 quick4(vec2 v, float period, uint salt) {
    uvec2 u = uvec2(ivec2(mod(v, period))) * uvec2(1597334677u, 3812015801u) + salt;
    uint n = (u.x ^ u.y) * 1664525u + 1013904223u;
    uvec4 q = uvec4(n, n * 747796405u, n * 2891336453u, n * 277803737u);
    q ^= q >> 15u;
    return vec4(q >> 8u) * (1.0 / 16777216.0);
}

// Moving caustics: the edges of a Voronoi pattern whose points circle slowly, a bright network.
float causticLayer(vec2 p, float t, float period, uint salt) {
    p += 0.15 * vec2(sin(p.y * 1.9 + t * 0.6), sin(p.x * 1.7 - t * 0.5));
    vec2 i = floor(p);
    vec2 g = p - i;
    float d1 = 8.0, d2 = 8.0;
    for (int y = -1; y <= 1; y++)
        for (int x = -1; x <= 1; x++) {
            vec2 c = vec2(float(x), float(y));
            vec4 h = quick4(i + c, period, salt);
            vec2 o = 0.5 + 0.38 * sin(t * (0.35 + 0.3 * h.zw) + 6.2831853 * h.xy);
            float d = length(c + o - g);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
    float edge = 1.0 - smoothstep(0.0, 0.16, d2 - d1);
    return edge * edge;
}
float caustics(vec2 p, float t) {
    // two networks at different sizes, bright where they meet (as light focused twice)
    float a = causticLayer(p, t, ${f(REEF_HASH_PERIOD * CAUSTIC_CELLS)}, 7u);
    float b = causticLayer(p * 1.7 + 0.37, t * 1.3, ${f(REEF_HASH_PERIOD * CAUSTIC_CELLS * 1.7)}, 8u);
    return 0.45 * a + 0.35 * b + 0.8 * a * b;
}

// One layer of drifting particles: at most one soft round flake per cell, in some cells only.
float snow(vec2 q, float cell, float size, uint salt) {
    vec2 p = q / cell;
    vec2 i = floor(p);
    vec4 h = quick4(i, 4096.0, salt);
    if (h.w < 0.55) return 0.0;
    vec2 c = 0.2 + 0.6 * h.xy + 0.08 * vec2(sin(uTime * 0.5 + h.z * 6.28), cos(uTime * 0.4 + h.w * 6.28));
    float d = length(p - i - c) * cell;
    float r = size * (0.6 + 0.8 * h.z);
    return (1.0 - smoothstep(0.3 * r, r, d)) * (0.45 + 0.55 * h.z);
}

void main() {
    // --- sand: broad light and dark patches ---
    vec2 sk = skew(vSt);
    float patches = 0.65 * valueNoise(sk / 2.0, ${f(REEF_HASH_PERIOD / 2)}, 3u)
                  + 0.35 * valueNoise(sk / 0.8, ${f(REEF_HASH_PERIOD / 0.8)}, 4u);
    patches = smoothstep(0.15, 0.85, patches);

    // --- reef: the key tile, each cell turned and tinted; the mask beside it ---
    vec2 kst = vSt * 0.5;
    vec2 v1, v2, v3;
    vec3 w;
    triangle(kst, v1, v2, v3, w);
    float krestore = inversesqrt(sqrt(dot(w, w)));
    vec2 kv[3] = vec2[3](v1, v2, v3);
    vec2 dkx = dFdx(kst) * ${f(REEF_CELL)};
    vec2 dky = dFdy(kst) * ${f(REEF_CELL)};
    // how far this pixel is from the view's centre, in key tiles: the lift pushes away from it
    vec2 away = (vPos - uCentre) * ${f((0.5 * REEF_CELL) / REEF_CELL_PIXELS)};
    vec3 keyA = vec3(0.0);
    vec3 keyB = vec3(0.0);
    vec4 mask = vec4(0.0);
    vec3 tint = vec3(0.0);
    for (int i = 0; i < 3; i++) {
        vec4 h = hash4(kv[i], ${f(REEF_HASH_PERIOD / 2)}, 1u);
        vec4 g = hash4(kv[i], ${f(REEF_HASH_PERIOD / 2)}, 2u);
        float angle = h.z * 6.2831853;
        mat2 turn = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
        vec2 uv = turn * ((kst - pointOf(kv[i])) * ${f(REEF_CELL)}) + h.xy;
        vec2 gx = turn * dkx, gy = turn * dky;
        vec4 m = textureGrad(uMask, uv, gx, gy);
        // a lifted texel is seen further out from the centre: look it up nearer the centre
        vec2 lifted = uv - turn * away * (m.g * ${f(LIFT)});
        float wi = w[i];
        mask += wi * m;
        keyA += wi * (textureGrad(uKeyA, lifted, gx, gy).rgb - uKeyMeanA);
        if (uMix > 0.0) keyB += wi * (textureGrad(uKeyB, lifted, gx, gy).rgb - uKeyMeanB);
        // brightness and hue a little different per cell (reef only, not its sand)
        tint += wi * ((g.x - 0.5) * 0.2 + (g.yzw - 0.5) * 0.12);
    }
    vec3 reef = uKeyMeanA + keyA * krestore;
    if (uMix > 0.0) reef = mix(reef, uKeyMeanB + keyB * krestore, uMix);
    float strength = mask.r;
    float lift = mask.g;
    reef *= 1.0 + tint * smoothstep(0.1, 0.3, strength);

    float detail = 1.0 + (mask.b - 0.5) * krestore * ${f(2 * SAND_DETAIL)};
    vec3 sand = mix(uDarkA, uLightA, patches);
    if (uMix > 0.0) sand = mix(sand, mix(uDarkB, uLightB, patches), uMix);
    sand *= detail;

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
    // a soft edge: the reef's own outline fades into the sand rather than being cut out
    float shown = smoothstep(threshold - 0.08, threshold + 0.04, strength);
    lift *= shown;
    vec3 colour = mix(sand, reef, shown);

    // --- live light ---
    float sun = mix(uCaustics.x, uCaustics.y, uMix);
    // caustics on the floor, a little shifted and weaker on the lifted reef
    float c = caustics(sk * ${f(CAUSTIC_CELLS)} - lift * 0.3, uTime);
    colour *= 1.0 + sun * c * (0.3 - 0.12 * lift) * vec3(1.0, 0.96, 0.82);
    // a faint haze drifting over the sand, thinner on the mound tops
    float veil = valueNoise(sk / 3.0 + vec2(uTime * 0.012, uTime * 0.007), ${f(REEF_HASH_PERIOD / 3)}, 5u);
    vec3 haze = mix(uDarkA, uDarkB, uMix);
    colour = mix(colour, haze, 0.14 * smoothstep(0.3, 0.9, veil) * (1.0 - lift));
    // slow light rays slanting through the water (screen fixed, like the sun)
    float across = dot(vPos, vec2(0.8, 0.6)) / 300.0;
    float rays = sin(across * 6.2831853 + uTime * 0.13) * sin(across * 2.618 - uTime * 0.09 + 1.3);
    rays = smoothstep(0.35, 1.0, rays) * (0.6 + 0.4 * sin(dot(vPos, vec2(-0.6, 0.8)) / 700.0 + uTime * 0.05));
    colour *= 1.0 + 0.22 * sun * rays;
    // particles between the reef and the arena
    float flake = 0.0;
${snowSource}
    vec3 speck = mix(uLightA, uLightB, uMix) * 1.25 + 0.02;
    colour = mix(colour, speck, flake * 0.55);
    finalColor = vec4(clamp(colour, 0.0, 1.0), 1.0);
}`;

/** The most reef pixels per stage pixel: the tiles hold three texels per stage pixel. */
export const REEF_MAX_RESOLUTION = 3;
/** Efficiency Mode works the reef out at this share of that (a soft picture, a quarter the cost). */
export const REEF_EFFICIENT_SCALE = 0.5;

/** One depth step's picture, as uploaded, and its colours. */
export interface ReefStep {
  /** The key tile (RGB). */
  coral: TextureSource;
  colours: ReefSandColours;
}

/** Fetches and decodes one picture. */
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

/** The reef's pictures: the shared mask and all five depth steps (the reef cross-fades any two). */
export interface ReefPictures {
  mask: TextureSource;
  steps: ReefStep[];
}

/** All five depth steps at once, and the mask. */
export async function loadReefSteps(): Promise<ReefPictures> {
  const [mask, keys] = await Promise.all([
    loadReefPicture(REEF_MASK_FILE),
    Promise.all(REEF_KEY_FILES.map(loadReefPicture)),
  ]);
  return { mask, steps: keys.map((coral, i) => ({ coral, colours: REEF_SAND_COLOURS[i]! })) };
}

/** A field as the renderer places its disc (see `PhotorealField`). */
interface ReefArena {
  field: Field;
  transform: { x: number; y: number; scale: number; alpha?: number };
}

const vec3 = () => ({ value: new Float32Array(3), type: 'vec3<f32>' as const });
const vec2 = () => ({ value: new Float32Array(2), type: 'vec2<f32>' as const });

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
  private pictures: ReefPictures | null = null;
  private shown: [number, number] = [-1, -1];
  /** The arena's move on the screen so far (stage pixels), for the particles' parallax. */
  private drift = { x: 0, y: 0 };
  private lastOrigin: Point | null = null;
  /** Animation clock (seconds): runs only while the light may move. */
  private clock = 0;
  private lastNow: number | null = null;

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
        uMask: Texture.EMPTY.source,
        uKeyA: Texture.EMPTY.source,
        uKeyB: Texture.EMPTY.source,
        reefUniforms: {
          uSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
          uOrigin: vec2(),
          uDarkA: vec3(),
          uDarkB: vec3(),
          uLightA: vec3(),
          uLightB: vec3(),
          uKeyMeanA: vec3(),
          uKeyMeanB: vec3(),
          uCaustics: vec2(),
          uMix: { value: 0, type: 'f32' },
          uArena: { value: new Float32Array(4 * ARENAS), type: 'vec4<f32>', size: ARENAS },
          uCentre: vec2(),
          uDrift: vec2(),
          uTime: { value: 0, type: 'f32' },
        },
      },
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
    this.offstage.addChild(this.mesh);
    this.root.addChild(this.picture);
    this.root.visible = false;
  }

  /** The mask and the five depth steps, shallow first; until they are given nothing is drawn. */
  setKeys(pictures: ReefPictures) {
    this.pictures = pictures;
    this.shader.resources.uMask = pictures.mask;
    this.shown = [-1, -1];
  }

  get ready() {
    return this.pictures !== null;
  }

  /**
   * The reef's picture of this frame (the render texture) for the tank film to refract; null
   * until the reef is drawn. Use this rather than `root`'s children: the reef's own structure may
   * change.
   */
  get filmBackdrop(): RenderTexture | null {
    return this.root.visible ? this.target : null;
  }

  /**
   * Covers `view` (the visible area, in this layer's pixels), with the reef's origin at `origin`
   * in the same pixels, at world light `light`, thinning the reef toward the arenas' middles.
   * The light's movement (caustics, rays, particles, haze) stands still when `efficient` or
   * `reduced` (reduced motion, decision 150).
   */
  update(
    view: { rootX: number; rootY: number; width: number; height: number },
    origin: Point,
    light: number,
    efficient: boolean,
    arenas: readonly ReefArena[] = [],
    reduced = false,
  ) {
    if (!this.pictures) return;
    const steps = this.pictures.steps;
    this.root.visible = true;
    this.mesh.scale.set(view.width, view.height);
    const blend = reefBlend(light, efficient);
    const a = steps[blend.lower]!,
      b = steps[blend.upper]!;
    const resources = this.shader.resources;
    if (this.shown[0] !== blend.lower || this.shown[1] !== blend.upper) {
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
      (uniforms[`uDark${suffix}`] as Float32Array).set(step.colours.dark);
      (uniforms[`uLight${suffix}`] as Float32Array).set(step.colours.light);
      (uniforms[`uKeyMean${suffix}`] as Float32Array).set(step.colours.key);
    }
    (uniforms.uCaustics as Float32Array).set([a.colours.caustics, b.colours.caustics]);
    uniforms.uMix = blend.t;
    (uniforms.uCentre as Float32Array).set([view.width / 2, view.height / 2]);
    // the particles follow the arena's move by their own parallax: the reef's origin moves by
    // REEF_PARALLAX of it (a jump, when the origin wraps or is placed anew, is not a move)
    if (this.lastOrigin) {
      const dx = origin.x - this.lastOrigin.x,
        dy = origin.y - this.lastOrigin.y;
      if (Math.hypot(dx, dy) < 1000) {
        this.drift.x = (this.drift.x + dx / REEF_PARALLAX) % 1e5;
        this.drift.y = (this.drift.y + dy / REEF_PARALLAX) % 1e5;
      }
    }
    this.lastOrigin = { x: origin.x, y: origin.y };
    (uniforms.uDrift as Float32Array).set([this.drift.x, this.drift.y]);
    const now = performance.now() / 1000;
    if (this.lastNow !== null && !efficient && !reduced)
      this.clock = (this.clock + Math.min(0.1, Math.max(0, now - this.lastNow))) % TIME_WRAP;
    this.lastNow = now;
    uniforms.uTime = this.clock;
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
    // as many reef pixels as the screen shows per layer pixel, at most as many as the tiles hold
    const m = this.root.worldTransform;
    const layerScale = Math.hypot(m.a, m.b) || 1;
    const resolution =
      Math.min(this.renderer.resolution * layerScale, REEF_MAX_RESOLUTION) *
      (efficient ? REEF_EFFICIENT_SCALE : 1);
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
    if (this.pictures) {
      this.pictures.mask.destroy();
      for (const step of this.pictures.steps) step.coral.destroy();
    }
  }
}
