// The photoreal test's background: "Reef to abyss" (decisions 176, 181, 184), drawn under the whole
// picture, inside and outside the arena. Five depth steps (A-1 shallow to A-5 abyss) are cross-faded
// by the world light, so the reef darkens smoothly on the way out and during a crossing.
//
// Each step is two pictures cut from our coral render: a small seamless tile of clear sand, and an
// atlas of the coral mounds cut out one by one. The sand covers everything; repeated as it is the
// same ripple would come back every couple of hundred pixels, so the shader lays a triangle lattice
// over it and gives each lattice point its own random place in the tile, blending the three around
// a pixel (with the contrast kept, Heitz and Neyret 2018): no tile is seen twice in a row and none
// is mirrored. The mounds are dropped onto the sand one per point of a wider lattice, each turned,
// sized and moved at random and some left out, so corals stand apart on pale sand as in the key
// picture ("Natural", decision 181), and they keep out of the middle of the arenas, where the tanks
// and the help text are. The reef keeps its place in the world (with a slight parallax: it lies
// below the arena), whatever the screen's size or the arena's.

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
import {
  REEF_ARENA_CLEAR,
  REEF_ATLAS_SIDE,
  REEF_CELL,
  REEF_CELL_PIXELS,
  REEF_HASH_PERIOD,
  REEF_KEYS,
  REEF_MOUND_JITTER,
  REEF_MOUND_KEEP,
  REEF_MOUND_SCALE,
  REEF_MOUND_SPACING,
  REEF_PIXELS_PER_SOURCE,
  reefBlend,
  type Point,
} from './reef-keys';
import { REEF_MOUNDS, REEF_SAND_MEANS } from './reef-mounds';

/** The sand tiles, shallow first (the coral atlases are `REEF_KEY_FILES`). */
export const REEF_SAND_FILES = Array.from({ length: REEF_KEYS }, (_, i) => `sand-${i}.webp`);

/** Arenas the shader keeps the mounds away from: the two nearest are enough. */
const ARENAS = 2;
const MOUNDS = REEF_MOUNDS.length;
const f = (value: number) => value.toFixed(6);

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

// Lattice: Mikkelsen's triangle grid (2022), in cells. A lattice point's random numbers come from
// its index modulo the hash period (half of it for the mounds' lattice, which is twice as wide),
// so the picture is the same after a whole period (the origin is kept small by that, see
// `wrapReefOrigin`). The hash works on integers: the usual fract(sin(x) * 43758.5) breaks down on
// GPUs whose sine is coarse for large x, which gave neighbouring cells the same place in the tile
// and repeated the same corals a few dozen pixels apart.
const fragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 vPos;
in vec2 vSt;
out vec4 finalColor;
uniform sampler2D uSandA;
uniform sampler2D uSandB;
uniform sampler2D uCoralA;
uniform sampler2D uCoralB;
uniform vec3 uMeanA;
uniform vec3 uMeanB;
uniform float uMix;
uniform vec2 uOrigin;
uniform vec4 uMound[${MOUNDS}];
uniform vec2 uMoundHalf[${MOUNDS}];
uniform vec4 uArena[${ARENAS}];

vec4 hash4(vec2 v, float period, uint salt) {
    uvec4 u = uvec4(uvec2(ivec2(mod(v, period))), salt, 0x9e37u);
    u = u * 1664525u + 1013904223u;
    u.x += u.y * u.w; u.y += u.z * u.x; u.z += u.x * u.y; u.w += u.y * u.z;
    u ^= u >> 16u;
    u.x += u.y * u.w; u.y += u.z * u.x; u.z += u.x * u.y; u.w += u.y * u.z;
    return vec4(u >> 8u) * (1.0 / 16777216.0);
}
vec2 pointOf(vec2 v) { return vec2(v.x + 0.5 * v.y, v.y * 0.8660254); }

// The triangle around st: its three corners and their weights.
void triangle(vec2 st, out vec2 v1, out vec2 v2, out vec2 v3, out vec3 w) {
    vec2 sk = vec2(st.x - st.y * 0.57735027, st.y * 1.15470054);
    vec2 base = floor(sk);
    vec2 g = sk - base;
    float z = 1.0 - g.x - g.y;
    float s = step(0.0, -z);
    float s2 = 2.0 * s - 1.0;
    w = vec3(-z * s2, s - g.y * s2, s - g.x * s2);
    v1 = base + vec2(s, s);
    v2 = base + vec2(s, 1.0 - s);
    v3 = base + vec2(1.0 - s, s);
}

vec3 sand(sampler2D key, vec3 mean, vec2 uv1, vec2 uv2, vec2 uv3, vec3 w, vec2 gx, vec2 gy) {
    vec3 c = w.x * (textureGrad(key, uv1, gx, gy).rgb - mean)
           + w.y * (textureGrad(key, uv2, gx, gy).rgb - mean)
           + w.z * (textureGrad(key, uv3, gx, gy).rgb - mean);
    // Half of the full contrast restore: the full one turns the blend zones grainy.
    return mean + c * inversesqrt(sqrt(dot(w, w)));
}

// The mound of coral lattice point v over this pixel: colour and alpha, and its stacking order.
vec4 mound(vec2 v, vec2 q, vec2 dqx, vec2 dqy, out float order) {
    vec4 a = hash4(v, ${f(REEF_HASH_PERIOD / 2)}, 1u);
    vec4 b = hash4(v, ${f(REEF_HASH_PERIOD / 2)}, 2u);
    order = b.w;
    if (a.x > ${f(REEF_MOUND_KEEP)}) return vec4(0.0);
    int k = min(int(a.y * ${f(MOUNDS)}), ${MOUNDS - 1});
    float angle = a.z * 6.2831853;
    float scale = mix(${f(REEF_MOUND_SCALE[0])}, ${f(REEF_MOUND_SCALE[1])}, a.w);
    vec2 centre = pointOf(v) * ${f(REEF_MOUND_SPACING)} + (b.xy * 2.0 - 1.0) * ${f(REEF_MOUND_JITTER)};
    // keep out of the arenas' middles
    float keep = 1.0;
    for (int i = 0; i < ${ARENAS}; i++) {
        vec4 arena = uArena[i];
        if (arena.z <= 0.0) continue;
        float d = length(centre + uOrigin - arena.xy) / arena.z;
        keep *= mix(1.0, smoothstep(${f(REEF_ARENA_CLEAR[1])}, ${f(REEF_ARENA_CLEAR[0])}, d), arena.w);
    }
    if (keep <= 0.0) return vec4(0.0);
    // nearing the middle a mound mostly shrinks, and only fades at the last
    scale *= mix(0.45, 1.0, keep);
    mat2 turn = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
    vec2 half_ = uMoundHalf[k];
    vec2 local = turn * (q - centre) / scale;
    if (abs(local.x) >= half_.x || abs(local.y) >= half_.y) return vec4(0.0);
    vec4 box = uMound[k];
    vec2 uv = box.xy + (local / half_ * 0.5 + 0.5) * box.zw;
    // Derivatives from the pixel's place (smooth everywhere), not from uv (which jumps between
    // mounds), so the mip level is right up to a mound's edge.
    vec2 toUv = 0.5 * box.zw / (half_ * scale);
    vec2 gx = (turn * dqx) * toUv;
    vec2 gy = (turn * dqy) * toUv;
    vec4 c = textureGrad(uCoralA, uv, gx, gy);
    if (uMix > 0.0) c = mix(c, textureGrad(uCoralB, uv, gx, gy), uMix);
    return vec4(c.rgb, c.a * smoothstep(0.0, 0.35, keep));
}

void main() {
    vec2 v1, v2, v3;
    vec3 w;
    triangle(vSt, v1, v2, v3, w);
    w = w * w;
    w = w * w * w;
    w /= (w.x + w.y + w.z);
    vec2 uv1 = (vSt - pointOf(v1)) * ${f(REEF_CELL)} + hash4(v1, ${f(REEF_HASH_PERIOD)}, 0u).xy;
    vec2 uv2 = (vSt - pointOf(v2)) * ${f(REEF_CELL)} + hash4(v2, ${f(REEF_HASH_PERIOD)}, 0u).xy;
    vec2 uv3 = (vSt - pointOf(v3)) * ${f(REEF_CELL)} + hash4(v3, ${f(REEF_HASH_PERIOD)}, 0u).xy;
    vec2 gx = dFdx(vSt) * ${f(REEF_CELL)};
    vec2 gy = dFdy(vSt) * ${f(REEF_CELL)};
    vec3 c = sand(uSandA, uMeanA, uv1, uv2, uv3, w, gx, gy);
    if (uMix > 0.0) c = mix(c, sand(uSandB, uMeanB, uv1, uv2, uv3, w, gx, gy), uMix);

    // The mounds of the three coral lattice points around the pixel, stacked in their own order
    // (the same on both sides of a triangle's edge, so overlapping mounds never swap there).
    vec2 q = vPos - uOrigin;
    vec2 m1, m2, m3;
    vec3 unused;
    triangle(q / ${f(REEF_MOUND_SPACING)}, m1, m2, m3, unused);
    vec2 dqx = dFdx(q), dqy = dFdy(q);
    float o1, o2, o3;
    vec4 c1 = mound(m1, q, dqx, dqy, o1);
    vec4 c2 = mound(m2, q, dqx, dqy, o2);
    vec4 c3 = mound(m3, q, dqx, dqy, o3);
    vec4 t; float ot;
    if (o1 > o2) { t = c1; c1 = c2; c2 = t; ot = o1; o1 = o2; o2 = ot; }
    if (o2 > o3) { t = c2; c2 = c3; c3 = t; ot = o2; o2 = o3; o3 = ot; }
    if (o1 > o2) { t = c1; c1 = c2; c2 = t; }
    c = mix(c, c1.rgb, c1.a);
    c = mix(c, c2.rgb, c2.a);
    c = mix(c, c3.rgb, c3.a);
    finalColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

/**
 * The reef is worked out at this share of the canvas's resolution and stretched over it: it is a
 * soft, pre-blurred picture, and its shader then costs a quarter.
 */
export const REEF_RENDER_SCALE = 0.5;

/** One depth step's pictures, as uploaded. */
export interface ReefStep {
  sand: TextureSource;
  coral: TextureSource;
  /** The sand's mean colour (sRGB, 0..1). */
  mean: readonly [number, number, number];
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
  const [sands, corals] = await Promise.all([
    Promise.all(REEF_SAND_FILES.map(loadReefPicture)),
    Promise.all(REEF_KEY_FILES.map(loadReefPicture)),
  ]);
  return sands.map((sand, i) => ({ sand, coral: corals[i]!, mean: REEF_SAND_MEANS[i]! }));
}

/** A field as the renderer places its disc (see `PhotorealField`). */
interface ReefArena {
  field: Field;
  transform: { x: number; y: number; scale: number; alpha?: number };
}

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
    const box = new Float32Array(4 * MOUNDS);
    const half = new Float32Array(2 * MOUNDS);
    REEF_MOUNDS.forEach((m, i) => {
      box.set(
        [m.x, m.y, m.w, m.h].map((v) => v / REEF_ATLAS_SIDE),
        4 * i,
      );
      half.set(
        [(m.sourceW * REEF_PIXELS_PER_SOURCE) / 2, (m.sourceH * REEF_PIXELS_PER_SOURCE) / 2],
        2 * i,
      );
    });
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
        uCoralA: Texture.EMPTY.source,
        uCoralB: Texture.EMPTY.source,
        reefUniforms: {
          uSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
          uOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
          uMeanA: { value: new Float32Array(3), type: 'vec3<f32>' },
          uMeanB: { value: new Float32Array(3), type: 'vec3<f32>' },
          uMix: { value: 0, type: 'f32' },
          uMound: { value: box, type: 'vec4<f32>', size: MOUNDS },
          uMoundHalf: { value: half, type: 'vec2<f32>', size: MOUNDS },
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
   * in the same pixels, at world light `light`, keeping the mounds out of the arenas' middles.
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
      resources.uCoralA = a.coral;
      resources.uCoralB = b.coral;
      this.shown = [blend.lower, blend.upper];
    }
    const uniforms = resources.reefUniforms.uniforms;
    (uniforms.uSize as Float32Array).set([view.width, view.height]);
    (uniforms.uOrigin as Float32Array).set([origin.x, origin.y]);
    (uniforms.uMeanA as Float32Array).set(a.mean);
    (uniforms.uMeanB as Float32Array).set(b.mean);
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
