// The photoreal test's background: "Reef to abyss" (decisions 176, 181, 184), drawn under the whole
// picture, inside and outside the arena. Five key images (A-1 shallow to A-5 abyss) are cross-faded
// by the world light, so the reef darkens smoothly on the way out and during a crossing.
//
// The keys are small and repeat seamlessly; repeated as they are, the same coral would come back
// every few hundred pixels. The shader breaks that up: it lays a triangle lattice over the reef and
// gives each lattice point its own random place in the key, blending the three around a pixel
// (with the contrast kept, Heitz and Neyret 2018), so no tile is ever seen twice in a row and none
// is mirrored. The reef keeps its place in the world (with a slight parallax: it lies below the
// arena), whatever the screen's size or the arena's.

import {
  Container,
  Geometry,
  GlProgram,
  Mesh,
  RenderTexture,
  Shader,
  Sprite,
  Texture,
  type Renderer,
  type TextureSource,
} from 'pixi.js';
import {
  REEF_CELL,
  REEF_HASH_PERIOD,
  REEF_PIXELS_PER_TEXEL,
  REEF_TEXTURE_SIDE,
  reefBlend,
  type Point,
} from './reef-keys';
import type { LoadedPicture } from './assets';

const CELL_PIXELS = REEF_CELL * REEF_TEXTURE_SIDE * REEF_PIXELS_PER_TEXEL;

// GLSL ES 3.00 (WebGL2): the fragment shader needs `textureGrad` and `dFdx`.
const vertex = `#version 300 es
in vec2 aPosition;
out vec2 vSt;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uSize;
uniform vec2 uOrigin;
uniform float uCellPixels;
void main() {
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vSt = (aPosition * uSize - uOrigin) / uCellPixels;
}`;

// Lattice: Mikkelsen's triangle grid (2022), in cells. A lattice point's random offset comes from
// its index modulo the hash period, so the picture is the same after a whole period (the origin is
// kept small by that, see `wrapReefOrigin`).
const fragment = `#version 300 es
in vec2 vSt;
out vec4 finalColor;
uniform sampler2D uKeyA;
uniform sampler2D uKeyB;
uniform vec3 uMeanA;
uniform vec3 uMeanB;
uniform float uMix;
uniform float uCell;
vec2 hash2(vec2 v) {
    v = mod(v, ${REEF_HASH_PERIOD.toFixed(1)});
    return fract(sin(vec2(dot(v, vec2(127.1, 311.7)), dot(v, vec2(269.5, 183.3)))) * 43758.5453);
}
vec2 pointOf(vec2 v) { return vec2(v.x + 0.5 * v.y, v.y * 0.8660254); }
vec3 tiled(sampler2D key, vec3 mean, vec2 uv1, vec2 uv2, vec2 uv3, vec3 w, vec2 gx, vec2 gy) {
    vec3 c = w.x * (textureGrad(key, uv1, gx, gy).rgb - mean)
           + w.y * (textureGrad(key, uv2, gx, gy).rgb - mean)
           + w.z * (textureGrad(key, uv3, gx, gy).rgb - mean);
    // Half of the full contrast restore: the full one turns the blend zones grainy.
    return mean + c * inversesqrt(sqrt(dot(w, w)));
}
void main() {
    vec2 sk = vec2(vSt.x - vSt.y * 0.57735027, vSt.y * 1.15470054);
    vec2 base = floor(sk);
    vec2 f = sk - base;
    float z = 1.0 - f.x - f.y;
    float s = step(0.0, -z);
    float s2 = 2.0 * s - 1.0;
    vec3 w = vec3(-z * s2, s - f.y * s2, s - f.x * s2);
    vec2 v1 = base + vec2(s, s);
    vec2 v2 = base + vec2(s, 1.0 - s);
    vec2 v3 = base + vec2(1.0 - s, s);
    w = w * w;
    w = w * w * w;
    w /= (w.x + w.y + w.z);
    vec2 uv1 = (vSt - pointOf(v1)) * uCell + hash2(v1);
    vec2 uv2 = (vSt - pointOf(v2)) * uCell + hash2(v2);
    vec2 uv3 = (vSt - pointOf(v3)) * uCell + hash2(v3);
    vec2 gx = dFdx(vSt) * uCell;
    vec2 gy = dFdy(vSt) * uCell;
    vec3 c = tiled(uKeyA, uMeanA, uv1, uv2, uv3, w, gx, gy);
    if (uMix > 0.0) c = mix(c, tiled(uKeyB, uMeanB, uv1, uv2, uv3, w, gx, gy), uMix);
    finalColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

/**
 * The reef is worked out at this share of the canvas's resolution and stretched over it: it is a
 * soft, pre-blurred picture, and its shader (six texture reads a pixel) then costs a quarter.
 */
export const REEF_RENDER_SCALE = 0.5;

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
  private keys: readonly LoadedPicture[] = [];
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
        uKeyA: Texture.EMPTY.source,
        uKeyB: Texture.EMPTY.source,
        reefUniforms: {
          uSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
          uOrigin: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
          uCellPixels: { value: CELL_PIXELS, type: 'f32' },
          uMeanA: { value: new Float32Array(3), type: 'vec3<f32>' },
          uMeanB: { value: new Float32Array(3), type: 'vec3<f32>' },
          uMix: { value: 0, type: 'f32' },
          uCell: { value: REEF_CELL, type: 'f32' },
        },
      },
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
    this.offstage.addChild(this.mesh);
    this.root.addChild(this.picture);
    this.root.visible = false;
  }

  /** The five keys, shallow first; until they are given nothing is drawn. */
  setKeys(keys: readonly LoadedPicture[]) {
    this.keys = keys;
    this.shown = [-1, -1];
  }

  get ready() {
    return this.keys.length > 0;
  }

  /**
   * Covers `size` (the visible area, in this layer's pixels), with the reef's origin at `origin`
   * in the same pixels, at world light `light`.
   */
  update(
    size: { width: number; height: number },
    origin: Point,
    light: number,
    efficient: boolean,
  ) {
    if (!this.ready) return;
    this.root.visible = true;
    this.mesh.scale.set(size.width, size.height);
    const blend = reefBlend(light, efficient);
    const a = this.keys[blend.lower]!,
      b = this.keys[blend.upper]!;
    const resources = this.shader.resources;
    if (this.shown[0] !== blend.lower || this.shown[1] !== blend.upper) {
      resources.uKeyA = a.source as TextureSource;
      resources.uKeyB = b.source as TextureSource;
      this.shown = [blend.lower, blend.upper];
    }
    const uniforms = resources.reefUniforms.uniforms;
    (uniforms.uSize as Float32Array).set([size.width, size.height]);
    (uniforms.uOrigin as Float32Array).set([origin.x, origin.y]);
    (uniforms.uMeanA as Float32Array).set(a.mean);
    (uniforms.uMeanB as Float32Array).set(b.mean);
    uniforms.uMix = blend.t;
    resources.reefUniforms.update();
    const resolution = this.renderer.resolution * REEF_RENDER_SCALE;
    if (!this.target) {
      this.target = RenderTexture.create({ width: size.width, height: size.height, resolution });
      this.picture.texture = this.target;
    } else if (
      this.target.width !== size.width ||
      this.target.height !== size.height ||
      this.target.source.resolution !== resolution
    )
      this.target.resize(size.width, size.height, resolution);
    this.renderer.render({ container: this.offstage, target: this.target, clear: true });
  }

  destroy() {
    this.root.destroy({ children: true });
    this.offstage.destroy({ children: true });
    this.target?.destroy(true);
    this.geometry.destroy(true);
    this.shader.destroy();
    for (const key of this.keys) key.source.destroy();
  }
}
