// The photoreal test's arena edge: the arena is the inside of one giant soap bubble (decision 213).
// In place of the field's blue disc and of the closed wave arena's ring (`field-disc.ts`,
// `field-gates.ts`), each drawn field gets its bubble wall: a faint pale veil over the reef inside,
// and along the wall a band of film (`arena-film.webp`: the bubble's own colours, soft rise at the
// wall, slow fall inward, pale bands). Decision 230: the wall also reads as a clear bubble. A thin
// bright line (about 2 px, thin-film tint, uneven along the angle) sits at the wall, a soap-colour
// sheen just inside it, and a soft dark halo just outside it (`arena-rim-glsl.ts`, shared with the
// journey shader). Decision 231: `uRim` carries the time and the cleared pulse (`cleared-pulse.ts`)
// that brightens the line and sheen. The interior stays clear. A wave arena's closed edge looks the
// same (spec, 9).

import { Container, Geometry, GlProgram, Mesh, Shader, Texture, type TextureSource } from 'pixi.js';
import { fieldBaseRadius } from '../../core/field-radius';
import type { Field } from '../../core/types';
import { ARENA_RIM_GLSL } from './arena-rim-glsl';
import type { LoadedPicture } from './assets';
import { MAX_PRESS, wallPress } from './press';
import { MAX_RIPPLES, RippleSet } from './ripple';

/** How far the film band reaches in from the wall, in field units (before the field's scale). */
export const ARENA_FILM_BAND = 78;
/** The veil over the whole inside: its colour (straight) and alpha. */
const VEIL = { colour: [0.86, 0.9, 0.9] as const, alpha: 0.06 };
/** The quad reaches this far past the wall, for the soft edge and the dark halo (up to 3 x 14). */
const MARGIN = 44;

/** What the cleared pulse asks of one wall this draw: breathing 0..1, shimmer progress 0..1 (0 off). */
export interface RimLevel {
  breathe: number;
  shimmer: number;
}

/** The arenas' light this draw, the same for the arena film and the journey. */
export interface ArenaLight {
  /** The rim's time in frames; 0 with reduced motion. */
  time: number;
  /** The field the cleared pulse is on (the current one), and its level. */
  field?: Field;
  level?: RimLevel;
  /** How dark the water is, 0 to 1. */
  dark?: number;
}

/** Writes the shaders' rim vector (`arena-rim-glsl.ts`) of the wall of `field`. */
export function writeRim(into: Float32Array, field: Field, light?: ArenaLight) {
  const level = light?.field === field ? light.level : undefined;
  into[0] = light?.time ?? 0;
  into[1] = level?.breathe ?? 0;
  into[2] = level?.shimmer ?? 0;
  into[3] = light?.dark ?? 0;
}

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
// Ripples where shots died at the wall (package 5): per ripple (angle, age 0..1, amplitude, 0); the
// first uRippleN are running.
uniform vec4 uRipples[${MAX_RIPPLES}];
uniform float uRippleN;
// Where bubbles press on this wall: per contact (angle, half width along the wall, height outward, 0).
uniform vec4 uPress[${MAX_PRESS}];
uniform float uPressN;
// The rim's animation: x time (render frames; 0 with reduced motion), y breathing, z shimmer progress.
uniform vec4 uRim;
${ARENA_RIM_GLSL}
// The wall's bulge at an angle: a smooth bump outward at each contact. The highest bump wins, so the
// bubbles side by side of a body that is over the rim make one outline and do not add up (decision 236).
float press(float ang) {
    float h = 0.0;
    for (int i = 0; i < ${MAX_PRESS}; i++) {
        if (float(i) >= uPressN) break;
        vec4 q = uPress[i];
        float da = abs(mod(ang - q.x + 3.14159265, 6.2831853) - 3.14159265) * uRadius / q.y;
        float b = q.z * exp(-da * da);
        // A smooth maximum: the valleys between neighbouring bumps fill in, so a cluster of bubbles
        // makes one rounded dome and no pointed tips between them (still no adding up).
        float k = 0.5 * max(h, b) + 1e-4;
        float m = max(k - abs(h - b), 0.0) / k;
        h = max(h, b) + m * m * k * 0.25;
    }
    return h;
}

// One ring wave along the wall: the arc length (field units) from the ripple's angle, the depth in
// from the wall. Two crests run away from the spot, the splash at the spot fades, and all of it
// dies off with the depth and the age.
float ripple(float ang, float inside) {
    float sum = 0.0;
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
        if (float(i) >= uRippleN) break;
        vec4 q = uRipples[i];
        float da = abs(mod(ang - q.x + 3.14159265, 6.2831853) - 3.14159265) * uRadius;
        float front = q.y * 120.0;
        float crest = exp(-pow((da - front) / 13.0, 2.0));
        float splash = exp(-pow(da / 22.0, 2.0)) * (1.0 - smoothstep(0.0, 0.35, q.y));
        float fade = (1.0 - q.y) * (1.0 - q.y);
        // Starts soft: the brightness rises over the first 12% of the life (about 4 frames).
        float rise = smoothstep(0.0, 0.12, q.y);
        sum += (0.55 * crest + 0.5 * splash) * fade * rise * q.z;
    }
    return sum * exp(-max(inside, 0.0) / 24.0);
}

void main() {
    float r = length(vLocal);
    float inside = uRadius - r;
    // Pressed from inside: the edge bulges outward where a bubble leans on it.
    if (uPressN > 0.5) inside += press(atan(vLocal.y, vLocal.x));
    float coverage = clamp(inside * vPixels + 0.5, 0.0, 1.0);
    float ang = atan(vLocal.y, vLocal.x);
    float x = ang * 0.15915494 + 0.5;
    float wave = 0.0;
    // Only near the wall and only while a ripple runs: the rest of the disc pays one test.
    if (uRippleN > 0.5 && inside < 90.0) wave = ripple(ang, inside);
    // The wave lifts the film a little towards the wall as well as brightening it.
    vec4 film = texture(uStrip, vec2(x, clamp((inside - wave * 7.0) / uBand, 0.0, 1.0)));
    film += vec4(0.78, 0.9, 1.0, 0.55) * wave * 0.4;
    vec4 veil = arenaVeil(uVeil, r / uRadius, uRim.w) * coverage;
    vec4 base = film * coverage + veil * (1.0 - film.a * coverage);
    // The clear rim lies over everything: line and sheen bend with the press and brighten with the wave.
    vec4 rimLight = arenaRim(inside, ang, vPixels, wave, uRim);
    finalColor = (rimLight + base * (1.0 - rimLight.a)) * uAlpha;
}`;

/** The arena film's shader sources, for the test that counts their uniform vectors. */
export const ARENA_FILM_SOURCE = { vertex, fragment };

interface FieldPlacement {
  field: Field;
  transform: { x: number; y: number; scale: number; alpha?: number };
}

export class ArenaFilm {
  /** Goes where the field gates go, above the field discs. */
  readonly root = new Container();
  private nodes = new Map<Field, Mesh<Geometry, Shader>>();
  /** The key of the fallback bubble's node (`setBubble`); it is no field. */
  private readonly bubbleKey = { boss: false } as unknown as Field;
  private geometries = new Map<string, Geometry>();
  /** The fields kept by the last `update`, reused every frame. */
  private readonly keep = new Set<Field>();
  private strip: LoadedPicture | null = null;
  private veil = new Float32Array([
    VEIL.colour[0] * VEIL.alpha,
    VEIL.colour[1] * VEIL.alpha,
    VEIL.colour[2] * VEIL.alpha,
    VEIL.alpha,
  ]);

  /** The ripples of each arena (where shots died at its wall), and whether they animate at all. */
  private readonly ripples = new WeakMap<Field, RippleSet>();
  private ripplesOn = true;
  /** The walls drawn this frame as circles in the film layer (the tanks' wall contact reads them). */
  private readonly walls: { x: number; y: number; r: number }[] = [];

  setStrip(strip: LoadedPicture) {
    this.strip = strip;
  }

  /** Ripples on or off (off in Efficiency Mode and with reduced motion); off also ends the running ones. */
  setRipples(on: boolean) {
    this.ripplesOn = on;
  }

  /** A shot died at the wall of `field` at `angle` (field coordinates); `now` is the render clock. */
  ripple(field: Field, angle: number, now: number) {
    if (!this.ripplesOn) return;
    let set = this.ripples.get(field);
    if (!set) this.ripples.set(field, (set = new RippleSet()));
    set.add(angle, now);
  }

  /** The walls placed by the last `update`, in the film layer's units. */
  get placed(): readonly { x: number; y: number; r: number }[] {
    return this.walls;
  }

  get ready() {
    return this.strip !== null;
  }

  /** The quad for a wall of `radius`; `extra` more field units past the wall for a high bulge. */
  private geometry(radius: number, extra = 0) {
    const key = `${radius}:${extra}`;
    let geometry = this.geometries.get(key);
    if (!geometry) {
      const h = radius + MARGIN + extra;
      geometry = new Geometry({
        attributes: { aPosition: [-h, -h, h, -h, h, h, -h, h] },
        indexBuffer: [0, 1, 2, 0, 2, 3],
      });
      this.geometries.set(key, geometry);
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
            uRipples: {
              value: new Float32Array(MAX_RIPPLES * 4),
              type: 'vec4<f32>',
              size: MAX_RIPPLES,
            },
            uRippleN: { value: 0, type: 'f32' },
            uPress: {
              value: new Float32Array(MAX_PRESS * 4),
              type: 'vec4<f32>',
              size: MAX_PRESS,
            },
            uPressN: { value: 0, type: 'f32' },
            uRim: { value: new Float32Array(4), type: 'vec4<f32>' },
          },
        },
      });
      node = new Mesh({ geometry: this.geometry(radius), shader });
      this.root.addChild(node);
      this.nodes.set(field, node);
    }
    return node;
  }

  /**
   * One wall per field in `fields`, placed as its disc would be; the others are dropped. A field in
   * `hidden` keeps its mesh but is not drawn: the journey layer (`journey-film.ts`) draws it while
   * the tank presses into it, leaves it or enters it.
   */
  update(
    fields: readonly FieldPlacement[],
    now = 0,
    hidden?: ReadonlySet<Field>,
    rim?: ArenaLight,
  ) {
    // The set and the wall records are reused from frame to frame (no allocation in the draw).
    const keep = this.keep;
    keep.clear();
    for (const { field } of fields) keep.add(field);
    keep.add(this.bubbleKey);
    for (const [field, node] of this.nodes)
      if (!keep.has(field)) {
        node.shader?.destroy();
        node.destroy();
        this.nodes.delete(field);
      }
    if (!this.strip) {
      this.walls.length = 0;
      wallPress.setWalls(this.walls);
      return;
    }
    let index = -1;
    for (const { field, transform } of fields) {
      index++;
      const node = this.node(field);
      node.visible = !hidden?.has(field);
      node.position.set(transform.x, transform.y);
      node.scale.set(transform.scale);
      const uniforms = node.shader!.resources.filmUniforms;
      uniforms.uniforms.uAlpha = transform.alpha ?? 1;
      const set = this.ripplesOn ? this.ripples.get(field) : undefined;
      uniforms.uniforms.uRippleN = set
        ? set.fill(now, uniforms.uniforms.uRipples as Float32Array)
        : 0;
      const pressed = uniforms.uniforms.uPress as Float32Array;
      const pressN = (uniforms.uniforms.uPressN = wallPress.fill(index, transform.scale, pressed));
      // A high bulge needs a bigger quad (steps of 48 units, so only a few are ever made).
      let high = 0;
      for (let k = 0; k < pressN; k++) high = Math.max(high, pressed[k * 4 + 2]!);
      const extra = Math.max(0, Math.ceil((high * 1.15 - MARGIN + 12) / 48)) * 48;
      const geometry = this.geometry(fieldBaseRadius(field), extra);
      if (node.geometry !== geometry) node.geometry = geometry;
      // The rim's time and, for the current field only, the cleared pulse.
      writeRim(uniforms.uniforms.uRim as Float32Array, field, rim);
      uniforms.update();
      const wall = this.walls[index] ?? { x: 0, y: 0, r: 0 };
      wall.x = transform.x;
      wall.y = transform.y;
      wall.r = fieldBaseRadius(field) * transform.scale;
      this.walls[index] = wall;
    }
    this.walls.length = index + 1;
    // The tanks drawn after this read the walls to press their bodies on (decision 236).
    wallPress.setWalls(this.walls);
  }

  /**
   * The journey's fallback (when its own shader cannot run): a film bubble of radius `r` at (x, y)
   * in place of the rules' flat disc, or null for none. Not a wall: the tanks never press on it.
   */
  setBubble(at: { x: number; y: number; r: number; alpha?: number } | null) {
    if (!at) {
      const node = this.nodes.get(this.bubbleKey);
      if (node) node.visible = false;
      return;
    }
    if (!this.strip) return;
    const node = this.node(this.bubbleKey);
    node.visible = true;
    node.position.set(at.x, at.y);
    node.scale.set(at.r / fieldBaseRadius(this.bubbleKey));
    const uniforms = node.shader!.resources.filmUniforms;
    uniforms.uniforms.uAlpha = at.alpha ?? 1;
    uniforms.uniforms.uRippleN = 0;
    uniforms.uniforms.uPressN = 0;
    uniforms.update();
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
