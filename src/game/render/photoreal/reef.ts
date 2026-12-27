// The photoreal test's background: "Reef to abyss" (decisions 210, 215, 218), drawn under the whole
// picture, inside and outside the arena. Round 6: the reef is whole pieces laid on a live sand.
//
// The sand is made here: large soft light and dark patches (value noise between the sand's two
// colours of the depth step) with a fine grit on top. On it lie the reef's pieces (see
// `reef-pieces.ts`): whole mounds and loose groups rendered on their own in Blender, each with its
// own ragged edge, contact shadow and camera blur, so nothing is ever cut by a mask, a circle or
// the arena's edge. Outside the arenas the floor is full of them; inside they thin toward the
// middle, whose third holds small pieces only. Over both, the live light: moving caustics, slow
// light rays slanting through the water, a faint drifting haze and two layers of particles at their
// own parallax. The light's movement stops in Efficiency Mode and with reduced motion.
//
// Depth: the five depth steps (A-1 shallow to A-5 abyss) are cross-faded by the world light. The
// sand takes the steps' colours; the pieces (rendered in A-1's light) are tinted by the step's
// reef colour against A-1's.
//
// All three layers are drawn into one picture per frame, which the tank film refracts.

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
} from 'pixi.js';
import { fieldBaseRadius } from '../../core/field-radius';
import type { Field } from '../../core/types';
import { photorealJson } from './file-loader';
import { decodePicture } from './assets';
import { REEF_GLOW, REEF_SAND_COLOURS, type ReefSandColours } from './reef-colours';
import {
  REEF_CELL_PIXELS,
  REEF_HASH_PERIOD,
  REEF_PARALLAX,
  reefBlend,
  type Point,
} from './reef-keys';
import {
  OUTSIDE_GROWTH,
  placeReefPieces,
  REEF_PIECE_SCALE,
  type PieceArena,
  type PlacedPiece,
  type ReefPieceSet,
} from './reef-pieces';

/** The pieces' list (names, files, centres), written by reef_pieces.py. */
export const REEF_PIECES_FILE = 'reef-pieces.json';

/** Arenas the reef thins in: the two nearest are enough. */
const ARENAS = 2;
const f = (value: number) => value.toFixed(6);

/** How strongly the sand's fine grit shows. */
const SAND_GRIT = 0.06;
/** Ripples per sand cell (a whole number, so they repeat with the lattice): about 40 px apart. */
const RIPPLES = 6;
/** How much the ripples lighten and darken the sand, at most. */
const RIPPLE_DEPTH = 0.07;
/** The deepest of the sand's patches: its dark colour toward the water's blue-green (round 4). */
const SHADE_TINT = 'vec3(0.78, 0.9, 0.97)';
/** Caustic cells per sand lattice cell (in skewed lattice units, so they repeat with it). */
const CAUSTIC_CELLS = 3;
/** How bright the caustics make the floor at most (a share of the sand's light colour), at full sun. */
const CAUSTIC_GAIN = 0.065;
/** The particle layers: cell size in stage pixels and parallax (the floor's is `REEF_PARALLAX`). */
const SNOW = [
  { cell: 64, parallax: 1.2, size: 1.7, salt: 11 },
  { cell: 38, parallax: 1.02, size: 1.0, salt: 12 },
] as const;
/** Animation time wraps after this many seconds (a full number of every cycle used below). */
const TIME_WRAP = 3600;

const vertex = `#version 300 es
in vec2 aPosition;
out vec2 vPos;
out vec2 vSt;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uSize;
uniform vec2 uOrigin;
uniform vec2 uCorner;
void main() {
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vec2 at = aPosition * uSize;
    vPos = at - uCorner;
    vSt = (at - uOrigin) / ${f(REEF_CELL_PIXELS)};
}`;

const snowSource = SNOW.map(
  ({ cell, parallax, size, salt }) =>
    `    flake = max(flake, snow(vPos - uDrift * ${f(parallax)} + vec2(0.0, uTime * ${f(cell * 0.09)}), ${f(cell)}, ${f(size)}, ${salt}u));`,
).join('\n');

// Shared by both shaders. The lattice is skewed (a triangle grid) and every hash takes its cell
// index modulo a whole number of hash periods, so the picture repeats with the origin's wrap. The
// hashes work on integers: the usual fract(sin(x) * 43758.5) breaks down on GPUs whose sine is
// coarse for large x.
const common = `#version 300 es
precision highp float;
precision highp int;
in vec2 vPos;
in vec2 vSt;
out vec4 finalColor;
uniform vec3 uDarkA;
uniform vec3 uDarkB;
uniform vec3 uLightA;
uniform vec3 uLightB;
uniform vec2 uCaustics;
uniform vec2 uDepthHaze;
uniform float uMix;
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
`;

// The sand: broad patches from blue-green shade over the darker sand to the light cream (round 4's
// colours), soft wind-less ripples (A-1's) bending with the patches, and a fine grit. The ripples
// run along the lattice's second axis a whole number of times per cell, so they repeat with it.
const sandFragment = `${common}
void main() {
    vec2 sk = skew(vSt);
    float patches = 0.65 * valueNoise(sk / 2.0, ${f(REEF_HASH_PERIOD / 2)}, 3u)
                  + 0.35 * valueNoise(sk / 0.8, ${f(REEF_HASH_PERIOD / 0.8)}, 4u);
    patches = smoothstep(0.3, 0.72, patches);
    float grit = 0.6 * valueNoise(sk * 6.0, ${f(REEF_HASH_PERIOD * 6)}, 5u)
               + 0.4 * valueNoise(sk * 17.0, ${f(REEF_HASH_PERIOD * 17)}, 6u);
    // ripples: bent by two noises, strongest in the open light patches, faint in the troughs
    float bend = 1.1 * valueNoise(sk * 1.3, ${f(REEF_HASH_PERIOD * 1.3)}, 9u)
               + 0.35 * valueNoise(sk * 4.0, ${f(REEF_HASH_PERIOD * 4)}, 10u);
    float wave = sin(6.2831853 * (sk.y * ${f(RIPPLES)} + sk.x * 1.0 + bend * 2.2));
    float crest = wave * 0.5 + 0.5;
    crest = crest * crest * (3.0 - 2.0 * crest);
    float ripple = (crest - 0.5) * (0.35 + 0.65 * valueNoise(sk / 1.5, ${f(REEF_HASH_PERIOD / 1.5)}, 11u));
    vec3 shadeA = uDarkA * ${SHADE_TINT};
    vec3 sand = patches < 0.4 ? mix(shadeA, uDarkA, patches / 0.4) : mix(uDarkA, uLightA, (patches - 0.4) / 0.6);
    if (uMix > 0.0) {
        vec3 shadeB = uDarkB * ${SHADE_TINT};
        vec3 b = patches < 0.4 ? mix(shadeB, uDarkB, patches / 0.4) : mix(uDarkB, uLightB, (patches - 0.4) / 0.6);
        sand = mix(sand, b, uMix);
    }
    sand *= 1.0 + ripple * ${f(2 * RIPPLE_DEPTH)} + (grit - 0.5) * ${f(2 * SAND_GRIT)};
    finalColor = vec4(clamp(sand, 0.0, 1.0), 1.0);
}`;

// The live light over sand and pieces, premultiplied: the caustics and rays add light (in the
// sand's light colour), the haze and particles lie over the floor.
const lightFragment = `${common}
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
    // soft lines: the camera's blur lies on the light as on the floor
    float edge = 1.0 - smoothstep(0.0, 0.42, d2 - d1);
    return edge * edge * edge;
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
    vec2 sk = skew(vSt);
    vec3 light = mix(uLightA, uLightB, uMix);
    float sun = mix(uCaustics.x, uCaustics.y, uMix);
    float c = caustics(sk * ${f(CAUSTIC_CELLS)}, uTime);
    // slow light rays slanting through the water (screen fixed, like the sun)
    float across = dot(vPos, vec2(0.8, 0.6)) / 300.0;
    float rays = sin(across * 6.2831853 + uTime * 0.13) * sin(across * 2.618 - uTime * 0.09 + 1.3);
    rays = smoothstep(0.35, 1.0, rays) * (0.6 + 0.4 * sin(dot(vPos, vec2(-0.6, 0.8)) / 700.0 + uTime * 0.05));
    vec3 add = light * sun * (c * ${f(CAUSTIC_GAIN)} * vec3(1.0, 0.96, 0.82) + 0.1 * rays);
    // a faint haze drifting over the floor
    float veil = valueNoise(sk / 3.0 + vec2(uTime * 0.012, uTime * 0.007), ${f(REEF_HASH_PERIOD / 3)}, 5u);
    // deeper down the water itself veils the floor: the pieces (lit as A-1) lose their colour
    float hazeA = 0.1 * smoothstep(0.3, 0.9, veil) + mix(uDepthHaze.x, uDepthHaze.y, uMix);
    vec3 haze = mix(uDarkA, uDarkB, uMix);
    // particles between the reef and the arena
    float flake = 0.0;
${snowSource}
    float speckA = flake * 0.55;
    // (in the deep the particles keep a faint blue-green, as lit by the glowing reef)
    vec3 speck = max(light * 1.25 + 0.02, vec3(0.07, 0.13, 0.18));
    float alpha = 1.0 - (1.0 - hazeA) * (1.0 - speckA);
    vec3 colour = add * (1.0 - hazeA) * (1.0 - speckA) + haze * hazeA * (1.0 - speckA) + speck * speckA;
    finalColor = vec4(colour, alpha);
}`;

/** The most reef pixels per stage pixel (the pieces hold two texels per stage pixel). */
export const REEF_MAX_RESOLUTION = 3;
/** Efficiency Mode works the reef out at this share of that (a soft picture, a quarter the cost). */
export const REEF_EFFICIENT_SCALE = 0.5;

/** One depth step's colours. */
export interface ReefStep {
  colours: ReefSandColours;
}

/** The reef's pictures: its pieces (smallest first) and the five depth steps' colours. */
export interface ReefPictures {
  set: ReefPieceSet;
  pieces: Texture[];
  steps: ReefStep[];
}

/** Frees the pieces' pictures. */
export function destroyReefPictures(pictures: ReefPictures) {
  for (const piece of pictures.pieces) piece.destroy(true);
}

/** Decodes one piece once per session (straight alpha in the file, premultiplied by the decoder). */
const decodePiece = (file: string) => decodePicture(file, { premultiplyAlpha: 'premultiply' });

/** A texture of a decoded piece. */
function pieceTexture(bitmap: ImageBitmap): Texture {
  const source = new ImageSource({
    resource: bitmap,
    alphaMode: 'premultiplied-alpha',
    scaleMode: 'linear',
    mipmapFilter: 'linear',
    autoGenerateMipmaps: true,
  });
  return new Texture({ source });
}

/** The sand alone, with no pieces on it: the same shader and colours, and no file to load. */
export const sandPictures = (): ReefPictures => ({
  set: { pxPerMetre: 0, pieces: [] },
  pieces: [],
  steps: REEF_SAND_COLOURS.map((colours) => ({ colours })),
});

/** The pieces and the five depth steps' colours. */
export async function loadReefSteps(): Promise<ReefPictures> {
  const set = await photorealJson<ReefPieceSet>(REEF_PIECES_FILE);
  // The textures are made after every piece is in, so a failed piece leaves none to free.
  const bitmaps = await Promise.all(set.pieces.map((piece) => decodePiece(piece.file)));
  const pieces = bitmaps.map(pieceTexture);
  return { set, pieces, steps: REEF_SAND_COLOURS.map((colours) => ({ colours })) };
}

/** A field as the renderer places its disc (see `PhotorealField`). */
interface ReefArena {
  field: Field;
  transform: { x: number; y: number; scale: number; alpha?: number };
}

const vec3 = () => ({ value: new Float32Array(3), type: 'vec3<f32>' as const });
const vec2 = () => ({ value: new Float32Array(2), type: 'vec2<f32>' as const });

function program(fragment: string, name: string) {
  return GlProgram.from({
    vertex,
    fragment,
    name,
    preferredVertexPrecision: 'highp',
    preferredFragmentPrecision: 'highp',
  });
}

/** The glow spot's picture side, texels. */
const GLOW_SIDE = 32;
/** The bioluminescence's colours: blue-green, blue, a little violet. */
const GLOW_COLOURS = [0x4fe3d0, 0x5ab4ff, 0x7dffc4, 0x9a86ff] as const;

/** A soft round spot (a bright core in a wide falloff), drawn once on a canvas. */
function glowTexture(): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = GLOW_SIDE;
  const context = canvas.getContext('2d')!;
  const r = GLOW_SIDE / 2;
  const gradient = context.createRadialGradient(r, r, 0, r, r, r);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.7)');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.18)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, GLOW_SIDE, GLOW_SIDE);
  return Texture.from(canvas);
}

const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);

export class ReefView {
  /** Goes under everything in the stage; placed over the visible area by `update`. */
  readonly root = new Container();
  private geometry = new Geometry({
    attributes: { aPosition: [0, 0, 1, 0, 1, 1, 0, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  /** Both shaders share one uniform group. */
  private uniforms = {
    uSize: { value: new Float32Array([1, 1]), type: 'vec2<f32>' as const },
    uOrigin: vec2(),
    uCorner: vec2(),
    uDarkA: vec3(),
    uDarkB: vec3(),
    uLightA: vec3(),
    uLightB: vec3(),
    uCaustics: vec2(),
    uDepthHaze: vec2(),
    uMix: { value: 0, type: 'f32' as const },
    uDrift: vec2(),
    uTime: { value: 0, type: 'f32' as const },
  };
  private sandShader: Shader;
  private lightShader: Shader;
  private sand: Mesh<Geometry, Shader>;
  private light: Mesh<Geometry, Shader>;
  private pieceLayer = new Container();
  private sprites: Sprite[] = [];
  /** The deep's glowing spots, over the pieces and the water's light. */
  private glowLayer = new Container();
  private glows: Sprite[] = [];
  private glowTexture = glowTexture();
  /** The layers' own root, rendered into `target`; not in the stage. */
  private offstage = new Container();
  private target: RenderTexture | null = null;
  private picture = new Sprite();
  private pictures: ReefPictures | null = null;
  /** The largest piece's half-diagonal, stage pixels. */
  private reach = 0;
  /** The arena's move on the screen so far (stage pixels), for the particles' parallax. */
  private drift = { x: 0, y: 0 };
  private lastOrigin: Point | null = null;
  /** Animation clock (seconds): runs only while the light may move. */
  private clock = 0;
  private lastNow: number | null = null;

  constructor(private renderer: Renderer) {
    this.sandShader = new Shader({
      glProgram: program(sandFragment, 'photoreal-reef-sand'),
      resources: { reefUniforms: this.uniforms },
    });
    const group = this.sandShader.resources.reefUniforms;
    this.lightShader = new Shader({
      glProgram: program(lightFragment, 'photoreal-reef-light'),
      resources: { reefUniforms: group },
    });
    this.sand = new Mesh({ geometry: this.geometry, shader: this.sandShader });
    this.light = new Mesh({ geometry: this.geometry, shader: this.lightShader });
    this.offstage.addChild(this.sand, this.pieceLayer, this.light, this.glowLayer);
    this.root.addChild(this.picture);
    this.root.visible = false;
  }

  /** The pieces and the depth steps' colours; until they are given nothing is drawn. */
  setKeys(pictures: ReefPictures) {
    this.pictures = pictures;
    this.reach = Math.max(
      0,
      ...pictures.pieces.map(
        (piece, i) =>
          Math.hypot(
            Math.max(
              pictures.set.pieces[i]!.centre[0],
              piece.width - pictures.set.pieces[i]!.centre[0],
            ),
            Math.max(
              pictures.set.pieces[i]!.centre[1],
              piece.height - pictures.set.pieces[i]!.centre[1],
            ),
          ) *
          REEF_PIECE_SCALE *
          1.18 *
          (1 + OUTSIDE_GROWTH),
      ),
    );
  }

  get ready() {
    return this.pictures !== null;
  }

  /** The pieces' textures as uploaded (RGBA with mipmaps) plus this frame's picture, bytes. */
  get bytes(): number {
    if (!this.pictures) return 0;
    const pieces = this.pictures.pieces.reduce(
      (sum, piece) => sum + piece.source.pixelWidth * piece.source.pixelHeight * 4 * (4 / 3),
      0,
    );
    const target = this.target
      ? this.target.source.pixelWidth * this.target.source.pixelHeight * 4
      : 0;
    return Math.round(pieces + target);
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
   * `reduced` (reduced motion, decision 150). `corner`: where the window's corner lies in a view that
   * is larger than the window; the rays and particles belong to the window.
   */
  update(
    view: { rootX: number; rootY: number; width: number; height: number; corner?: Point },
    origin: Point,
    light: number,
    efficient: boolean,
    arenas: readonly ReefArena[] = [],
    reduced = false,
  ) {
    const pictures = this.pictures;
    if (!pictures) return;
    const steps = pictures.steps;
    this.root.visible = true;
    this.sand.scale.set(view.width, view.height);
    this.light.scale.set(view.width, view.height);
    const blend = reefBlend(light, efficient);
    const a = steps[blend.lower]!,
      b = steps[blend.upper]!;
    const group = this.sandShader.resources.reefUniforms;
    const uniforms = group.uniforms;
    (uniforms.uSize as Float32Array).set([view.width, view.height]);
    (uniforms.uOrigin as Float32Array).set([origin.x, origin.y]);
    const { x: cornerX, y: cornerY } = view.corner ?? { x: 0, y: 0 };
    (uniforms.uCorner as Float32Array).set([cornerX, cornerY]);
    for (const [suffix, step] of [
      ['A', a],
      ['B', b],
    ] as const) {
      (uniforms[`uDark${suffix}`] as Float32Array).set(step.colours.dark);
      (uniforms[`uLight${suffix}`] as Float32Array).set(step.colours.light);
    }
    (uniforms.uCaustics as Float32Array).set([a.colours.caustics, b.colours.caustics]);
    (uniforms.uDepthHaze as Float32Array).set([a.colours.haze, b.colours.haze]);
    uniforms.uMix = blend.t;
    // the particles follow the arena's move by their own parallax: the reef's origin moves by
    // REEF_PARALLAX of it (a jump, when the origin wraps or is placed anew, is not a move)
    const fromCorner = { x: origin.x - cornerX, y: origin.y - cornerY };
    if (this.lastOrigin) {
      const dx = fromCorner.x - this.lastOrigin.x,
        dy = fromCorner.y - this.lastOrigin.y;
      if (Math.hypot(dx, dy) < 1000) {
        this.drift.x = (this.drift.x + dx / REEF_PARALLAX) % 1e5;
        this.drift.y = (this.drift.y + dy / REEF_PARALLAX) % 1e5;
      }
    }
    this.lastOrigin = fromCorner;
    (uniforms.uDrift as Float32Array).set([this.drift.x, this.drift.y]);
    const now = performance.now() / 1000;
    if (this.lastNow !== null && !efficient && !reduced)
      this.clock = (this.clock + Math.min(0.1, Math.max(0, now - this.lastNow))) % TIME_WRAP;
    this.lastNow = now;
    uniforms.uTime = this.clock;
    group.update();

    // the arenas nearest the middle of the view
    const cx = view.width / 2,
      cy = view.height / 2;
    const places: PieceArena[] = arenas
      .map(({ field, transform }) => ({
        x: view.rootX + transform.x,
        y: view.rootY + transform.y,
        radius: fieldBaseRadius(field) * transform.scale,
        alpha: transform.alpha ?? 1,
      }))
      .sort((p, q) => Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy))
      .slice(0, ARENAS);
    const glow =
      REEF_GLOW[blend.lower]! + (REEF_GLOW[blend.upper]! - REEF_GLOW[blend.lower]!) * blend.t;
    this.placePieces(pictures, view, origin, places, blend.t, a.colours, b.colours, glow);

    // as many reef pixels as the screen shows per layer pixel, at most as many as the pieces hold
    const m = this.root.worldTransform;
    const layerScale = Math.hypot(m.a, m.b) || 1;
    const resolution =
      Math.min(this.renderer.resolution * layerScale, REEF_MAX_RESOLUTION) *
      (efficient ? REEF_EFFICIENT_SCALE : 1);
    if (!this.target) {
      // (`dynamic`: the sprite that shows it takes a new size along.)
      this.target = RenderTexture.create({
        width: view.width,
        height: view.height,
        resolution,
        dynamic: true,
      });
      this.picture.texture = this.target;
    } else if (
      this.target.width !== view.width ||
      this.target.height !== view.height ||
      this.target.source.resolution !== resolution
    ) {
      this.target.resize(view.width, view.height, resolution);
      // Pixi says nothing of a new size that has as many pixels as the old one.
      this.target.update();
    }
    this.renderer.render({ container: this.offstage, target: this.target, clear: true });
  }

  /** Lays this frame's pieces, tinted by the depth step's reef colour against A-1's. */
  private placePieces(
    pictures: ReefPictures,
    view: { width: number; height: number },
    origin: Point,
    arenas: readonly PieceArena[],
    t: number,
    a: ReefSandColours,
    b: ReefSandColours,
    glow: number,
  ) {
    const first = REEF_SAND_COLOURS[0]!.key;
    const depth = [0, 1, 2].map((c) => (a.key[c]! + (b.key[c]! - a.key[c]!) * t) / first[c]!);
    const placed = placeReefPieces(pictures.pieces.length, view, origin, arenas, this.reach);
    while (this.sprites.length < placed.length) {
      const sprite = new Sprite();
      this.sprites.push(sprite);
      this.pieceLayer.addChild(sprite);
    }
    this.sprites.forEach((sprite, i) => {
      const piece = placed[i];
      sprite.visible = piece !== undefined;
      if (!piece) return;
      const texture = pictures.pieces[piece.kind]!;
      const info = pictures.set.pieces[piece.kind]!;
      sprite.texture = texture;
      sprite.anchor.set(info.centre[0] / texture.width, info.centre[1] / texture.height);
      sprite.position.set(piece.x, piece.y);
      sprite.rotation = piece.rotation;
      sprite.scale.set(piece.scale);
      sprite.alpha = piece.alpha;
      sprite.tint =
        (channel(piece.tint[0] * depth[0]!) << 16) |
        (channel(piece.tint[1] * depth[1]!) << 8) |
        channel(piece.tint[2] * depth[2]!);
    });
    this.placeGlows(pictures, placed, glow);
  }

  /**
   * The deep's bioluminescence: a few soft spots on some pieces, slowly breathing, in blue-green
   * to violet. Sparse and dim, calmer than the shots and the tanks.
   */
  private placeGlows(pictures: ReefPictures, placed: readonly PlacedPiece[], strength: number) {
    let used = 0;
    if (strength > 0.01) {
      for (const piece of placed) {
        const core = pictures.set.pieces[piece.kind]!.core * piece.scale;
        let h = Math.imul(piece.key ^ 0x5bd1e995, 0x2c1b3c6d) >>> 0;
        const next = () => {
          h = Math.imul(h ^ (h >>> 15), 0x297a2d39) >>> 0;
          h = (h ^ (h >>> 13)) >>> 0;
          return h / 0x100000000;
        };
        // about half the pieces glow, with one to three spots
        const spots = next() < 0.5 ? 0 : 1 + Math.floor(next() * 3);
        for (let s = 0; s < spots; s++) {
          if (used === this.glows.length) {
            const sprite = new Sprite(this.glowTexture);
            sprite.anchor.set(0.5);
            sprite.blendMode = 'add';
            this.glows.push(sprite);
            this.glowLayer.addChild(sprite);
          }
          const sprite = this.glows[used++]!;
          const angle = next() * Math.PI * 2,
            reach = Math.sqrt(next()) * core * 0.38;
          sprite.visible = true;
          sprite.position.set(piece.x + Math.cos(angle) * reach, piece.y + Math.sin(angle) * reach);
          sprite.scale.set((16 + 22 * next()) / GLOW_SIDE);
          sprite.tint = GLOW_COLOURS[Math.floor(next() * GLOW_COLOURS.length)]!;
          const breath = 0.65 + 0.35 * Math.sin(this.clock * (0.3 + 0.3 * next()) + next() * 6.28);
          sprite.alpha = strength * piece.alpha * (0.35 + 0.4 * next()) * breath;
        }
      }
    }
    for (let i = used; i < this.glows.length; i++) this.glows[i]!.visible = false;
  }

  destroy() {
    this.root.destroy({ children: true });
    this.offstage.destroy({ children: true });
    this.target?.destroy(true);
    this.geometry.destroy(true);
    this.sandShader.destroy();
    this.lightShader.destroy();
    this.glowTexture.destroy(true);
    if (this.pictures) destroyReefPictures(this.pictures);
  }
}
