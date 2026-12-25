// Draws the Massive Cannon's charge (`cannon-charge-pack.ts`): every shape of every charging cannon
// is one small quad of one instanced draw call, its numbers in a float texture, as the pops are.
// Nothing is drawn or uploaded while no cannon charges.

import {
  BufferImageSource,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  type TextureSource,
} from 'pixi.js';
import { ChargeBatch, MAX_SHAPES, SHAPE_FLOATS } from './cannon-charge-pack';

const VERTEX = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform sampler2D uData;
out vec2 vQ;
flat out vec2 vHalf;
flat out vec4 vShape;
void main() {
    int id = gl_InstanceID;
    vec4 head = texelFetch(uData, ivec2(0, id), 0);
    vec4 at = texelFetch(uData, ivec2(1, id), 0);
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    vQ = aPosition * at.zw;
    // Part units, x along the barrel from the boil's centre.
    vec2 p = at.xy + vQ;
    vec2 layer = head.xy + head.zw * p.x + vec2(-head.w, head.z) * p.y;
    gl_Position = vec4((m * vec3(layer, 1.0)).xy, 0.0, 1.0);
    vHalf = at.zw;
    vShape = texelFetch(uData, ivec2(2, id), 0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vQ;
flat in vec2 vHalf;
// x kind (0 glow, 1 ring, 2 bubble), y strength, z value, w side (0 player, 1 enemy)
flat in vec4 vShape;
out vec4 finalColor;

float disc(float d, float r, float aa) { return 1.0 - smoothstep(r - aa, r + aa, d); }
// Premultiplied "over".
void over(inout vec4 c, vec3 rgb, float a) { a = clamp(a, 0.0, 1.0); c = vec4(rgb * a, a) + c * (1.0 - a); }

void main() {
    vec3 deep = vShape.w > 0.5 ? vec3(0.93, 0.16, 0.52) : vec3(0.06, 0.40, 0.98);
    vec3 pale = vShape.w > 0.5 ? vec3(1.00, 0.62, 0.82) : vec3(0.52, 0.80, 1.00);
    float strength = vShape.y, value = vShape.z;
    float aa = max(fwidth(vQ.x), fwidth(vQ.y)) * 0.75 + 1e-3;
    vec4 c = vec4(0.0);
    if (vShape.x < 0.5) {
        vec2 s = vQ / (vHalf / 2.6);
        vec3 colour = value < 0.5 ? deep : value < 1.5 ? pale : vec3(1.0);
        over(c, colour, exp(-dot(s, s)) * strength);
    } else if (vShape.x < 1.5) {
        // A hot ring round the barrel, seen from the side: it bows towards the muzzle.
        float h = vHalf.y - 12.0;
        float d = length(vec2(vQ.x - 2.0 * (1.0 - (vQ.y * vQ.y) / (h * h)), max(abs(vQ.y) - h, 0.0)));
        over(c, deep, exp(-d * d / 22.0) * strength * 0.75);
        over(c, mix(pale, vec3(1.0), value), exp(-d * d / 4.0) * strength);
    } else {
        // A small soap bubble: a rim in the side colour, a thin fill and a window glint.
        float r = value, d = length(vQ);
        float inside = disc(d, r, aa);
        float n = clamp(d / max(r, 0.1), 0.0, 1.0);
        over(c, mix(pale, deep, n), inside * strength * (0.12 + 0.75 * n * n * n));
        over(c, vec3(1.0), disc(length(vQ - vec2(-0.32, -0.38) * r), r * 0.24, aa) * strength * 0.95);
        float x = (d - r * 0.93) / max(aa, r * 0.06);
        c.rgb += vec3(exp(-x * x) * strength * 0.25 * inside);
    }
    finalColor = c;
}`;

export class ChargeLayer {
  readonly root = new Container();
  readonly batch = new ChargeBatch();
  private readonly source = new BufferImageSource({
    resource: this.batch.data,
    width: SHAPE_FLOATS / 4,
    height: MAX_SHAPES,
    format: 'rgba32float',
    alphaMode: 'no-premultiply-alpha',
    scaleMode: 'nearest',
    autoGenerateMipmaps: false,
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
  });
  private readonly geometry = new Geometry({
    attributes: { aPosition: [-1, -1, 1, -1, 1, 1, -1, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  private readonly shader = new Shader({
    glProgram: GlProgram.from({
      vertex: VERTEX,
      fragment: FRAGMENT,
      name: 'photoreal-cannon-charge',
      preferredVertexPrecision: 'highp',
      preferredFragmentPrecision: 'highp',
    }),
    resources: { uData: this.source as TextureSource },
  });
  private readonly mesh = new Mesh({ geometry: this.geometry, shader: this.shader });

  constructor() {
    this.mesh.visible = false;
    this.root.addChild(this.mesh);
  }

  /** The graphics memory of the data texture, in bytes. */
  get dataBytes() {
    return MAX_SHAPES * SHAPE_FLOATS * 4;
  }

  private warm = false;

  /**
   * The next draw with no charge draws one shape of no size, so that the shader is compiled with
   * the game's first picture and not on the first charge.
   */
  warmUp() {
    this.warm = true;
  }

  /** Once per draw, after the tanks. */
  end() {
    const { count } = this.batch,
      // Nothing has been packed yet then, so the one shape is all zeros: it covers no pixel.
      shown = count || (this.warm ? 1 : 0);
    this.warm = false;
    this.mesh.visible = shown > 0;
    if (shown === 0) return;
    this.geometry.instanceCount = shown;
    // Only the rows in use.
    this.source.update(0, shown * (SHAPE_FLOATS / 4));
  }

  destroy() {
    this.root.destroy({ children: true });
    this.shader.destroy();
    this.geometry.destroy(true);
    this.source.destroy();
  }
}
