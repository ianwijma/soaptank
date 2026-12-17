// The photoreal test's arena edge: the arena is the inside of one giant soap bubble (decision 179).
// In place of the field's blue disc and of the closed wave arena's ring (`field-disc.ts`,
// `field-gates.ts`), each drawn field gets its bubble wall: a faint pale veil over the reef inside,
// and along the wall a band of film (`arena-film.webp`: the bubble's own colours, soft rise at the
// wall, slow fall inward, pale bands). No hard bright line: the wall is only where the veil and
// the band begin, soft over about a pixel. A wave arena's closed edge looks the same (spec, 9).

import { Container, Geometry, GlProgram, Mesh, Shader, Texture, type TextureSource } from 'pixi.js';
import { fieldBaseRadius } from '../../core/field-radius';
import type { Field } from '../../core/types';
import type { LoadedPicture } from './assets';

/** How far the film band reaches in from the wall, in field units (before the field's scale). */
export const ARENA_FILM_BAND = 78;
/** The veil over the whole inside: its colour (straight) and alpha. */
const VEIL = { colour: [0.86, 0.9, 0.9] as const, alpha: 0.06 };
/** The quad reaches this far past the wall, for the soft edge. */
const MARGIN = 6;

const vertex = `
in vec2 aPosition;
out vec2 vLocal;
out float vPixels;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uResolution;
void main() {
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vLocal = aPosition;
    vPixels = length(m[0].xy * uResolution * 0.5);
}`;

// The strip runs once round the wall (x wraps) and from the wall inward (y). Colours are
// premultiplied, as the strip was uploaded.
const fragment = `
in vec2 vLocal;
in float vPixels;
out vec4 finalColor;
uniform sampler2D uStrip;
uniform float uRadius;
uniform float uBand;
uniform vec4 uVeil;
uniform float uAlpha;
void main() {
    float r = length(vLocal);
    float inside = uRadius - r;
    float coverage = clamp(inside * vPixels + 0.5, 0.0, 1.0);
    float x = atan(vLocal.y, vLocal.x) * 0.15915494 + 0.5;
    vec4 film = texture(uStrip, vec2(x, clamp(inside / uBand, 0.0, 1.0)));
    vec4 veil = uVeil * coverage;
    finalColor = (film * coverage + veil * (1.0 - film.a * coverage)) * uAlpha;
}`;

interface FieldPlacement {
  field: Field;
  transform: { x: number; y: number; scale: number; alpha?: number };
}

export class ArenaFilm {
  /** Goes where the field gates go, above the field discs. */
  readonly root = new Container();
  private nodes = new Map<Field, Mesh<Geometry, Shader>>();
  private geometries = new Map<number, Geometry>();
  private strip: LoadedPicture | null = null;
  private veil = new Float32Array([
    VEIL.colour[0] * VEIL.alpha,
    VEIL.colour[1] * VEIL.alpha,
    VEIL.colour[2] * VEIL.alpha,
    VEIL.alpha,
  ]);

  setStrip(strip: LoadedPicture) {
    this.strip = strip;
  }

  get ready() {
    return this.strip !== null;
  }

  private geometry(radius: number) {
    let geometry = this.geometries.get(radius);
    if (!geometry) {
      const h = radius + MARGIN;
      geometry = new Geometry({
        attributes: { aPosition: [-h, -h, h, -h, h, h, -h, h] },
        indexBuffer: [0, 1, 2, 0, 2, 3],
      });
      this.geometries.set(radius, geometry);
    }
    return geometry;
  }

  private node(field: Field) {
    let node = this.nodes.get(field);
    if (!node) {
      const radius = fieldBaseRadius(field);
      const shader = new Shader({
        glProgram: GlProgram.from({
          vertex,
          fragment,
          name: 'photoreal-arena-film',
          preferredFragmentPrecision: 'highp',
        }),
        resources: {
          uStrip: (this.strip?.source ?? Texture.EMPTY.source) as TextureSource,
          filmUniforms: {
            uRadius: { value: radius, type: 'f32' },
            uBand: { value: ARENA_FILM_BAND, type: 'f32' },
            uVeil: { value: this.veil, type: 'vec4<f32>' },
            uAlpha: { value: 1, type: 'f32' },
          },
        },
      });
      node = new Mesh({ geometry: this.geometry(radius), shader });
      this.root.addChild(node);
      this.nodes.set(field, node);
    }
    return node;
  }

  /** One wall per field in `fields`, placed as its disc would be; the others are dropped. */
  update(fields: readonly FieldPlacement[]) {
    const keep = new Set(fields.map(({ field }) => field));
    for (const [field, node] of this.nodes)
      if (!keep.has(field)) {
        node.shader?.destroy();
        node.destroy();
        this.nodes.delete(field);
      }
    if (!this.strip) return;
    for (const { field, transform } of fields) {
      const node = this.node(field);
      node.position.set(transform.x, transform.y);
      node.scale.set(transform.scale);
      const uniforms = node.shader!.resources.filmUniforms;
      uniforms.uniforms.uAlpha = transform.alpha ?? 1;
      uniforms.update();
    }
  }

  destroy() {
    for (const node of this.nodes.values()) node.shader?.destroy();
    this.root.destroy({ children: true });
    this.nodes.clear();
    for (const geometry of this.geometries.values()) geometry.destroy(true);
    this.geometries.clear();
    this.strip?.source.destroy();
  }
}
