/**
 * Paints the parts of the UI kit. One hidden WebGL canvas (the sheet) draws every part that is due,
 * side by side; the caller copies each to where it belongs, so the sheet is read once a frame.
 */
import { FOAM_MOST, type Foam } from '../menu-foam';
import { FOAM_FRAGMENT, foamLists, foamUnit } from './foam-glsl';
import { KIT_LOOKS, type KitColour, type KitLook } from './tones';

/** What lies in a part: a switch's or a choice's bubble, with or without liquid up to it. */
export interface KitKnob {
  /** Its middle, from the part's own middle, and half its size, layout pixels. */
  x: number;
  halfWidth: number;
  halfHeight: number;
  /** Golden (the chosen one) or pale (a switch). */
  sun: boolean;
  /** How much of the tube behind it is full, 0 to 1 in cover. */
  liquid: number;
}
export interface KitShape {
  /** The part's own size, layout pixels. */
  width: number;
  height: number;
  /** CSS pixels on the screen for one layout pixel (the stage is drawn scaled). */
  scale: number;
  look: KitLook;
  /** Its own place in the uneven edge, so that neighbours differ. */
  seed: number;
  lit: number;
  sway: number;
  knob?: KitKnob;
}
export interface KitSpot {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Room round a part for its bow, its wobble and its soft edge, CSS pixels. */
export const KIT_MARGIN = 14;
const SHEET_WIDTH = 2048;

/** The size of a part's picture, device pixels. */
export const pictureSize = (shape: Pick<KitShape, 'width' | 'height' | 'scale'>, dpr: number) => ({
  width: Math.max(1, Math.round((shape.width * shape.scale + 2 * KIT_MARGIN) * dpr)),
  height: Math.max(1, Math.round((shape.height * shape.scale + 2 * KIT_MARGIN) * dpr)),
});

/** Lays pictures in rows; the sheet is as small as those rows. */
export function layOut(sizes: readonly { width: number; height: number }[]) {
  const limit = Math.max(SHEET_WIDTH, ...sizes.map(({ width }) => width));
  let x = 0,
    y = 0,
    row = 0,
    width = 0;
  const spots = sizes.map((size): KitSpot => {
    if (x + size.width > limit) {
      x = 0;
      y += row;
      row = 0;
    }
    const spot = { x, y, ...size };
    x += size.width;
    row = Math.max(row, size.height);
    width = Math.max(width, x);
    return spot;
  });
  return { spots, width, height: y + row };
}

const VERTEX = `#version 300 es
uniform vec2 size; out vec2 at;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = (corner - .5) * size;
  gl_Position = vec4(corner.x * 2. - 1., 1. - corner.y * 2., 0., 1.);
}`;
// All lengths are device pixels. The film is that of the tank bubbles
// (`photoreal/film-shader-source.ts`) without a team's colour: a soft uneven edge, a thin line on the
// lit side, a breath of interference and two small glints.
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 halfs, bow; uniform float corner, unit, seed, lit, warm;
uniform vec4 inner, outer, sunInner, sunOuter; uniform vec3 pale;
uniform vec4 knob; uniform vec3 knobKind; // x, 0, half size; whether there is one, is sun, liquid
in vec2 at; out vec4 colour;
const float px = .75;
const vec3 WARM = vec3(1., .82, .5);
vec4 over(vec4 below, vec3 c, float a) { return vec4(c * a, a) + below * (1. - a); }
vec4 mixed(vec4 a, vec4 b, float t) { vec4 c = mix(a, b, t); return vec4(c.rgb * c.a, c.a); }
float inside(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return r - length(max(q, 0.)) - min(max(q.x, q.y), 0.);
}
float turnOf(vec2 p, vec2 h, float r) {
  vec2 v = p - clamp(p, r - h, h - r);
  return atan(v.y, v.x + 1e-4);
}
float glint(float turn, float rn, float r, float a0, float hw, float r0, float th) {
  float da = abs(mod(turn - a0 + 3.1416, 6.2832) - 3.1416);
  float u = clamp(da / min(hw, 16. * unit / (r0 * r)), 0., 1.), along = (1. - u * u) * (1. - u * u);
  float dr = (rn - r0) * r / clamp(th * r, 1.3 * unit, 3.2 * unit);
  return along * exp(-dr * dr);
}
vec4 film(vec4 body, float d, float r, float turn, float drift, float gold) {
  float rn = clamp(1. - d / r, 0., .999), nz = sqrt(1. - rn * rn);
  float facing = cos(turn + 2.243), high = facing * .5 + .5, near = smoothstep(-.15, .75, facing);
  float wob = 1. + .22 * sin(turn * 2. + drift);
  float rimW = smoothstep(mix(.9, .78, high), 1., rn);
  vec3 tone = mix(pale, WARM, gold);
  body = over(body, tone, min(1., rimW * rimW * (.5 + .3 * lit + .3 * gold) * mix(.55, 1.25, high) * wob));
  float line = exp(-pow(d / (1.3 * unit), 2.));
  body = over(body, mix(tone, vec3(1.), .55), min(1., line * mix(.42, .95, near)));
  vec3 s = sin(vec3(.012857, .015709, .018571) * (300. + 70. * sin(drift)) * nz);
  vec3 bands = s * s; bands -= dot(bands, vec3(.333));
  body.rgb += body.a * bands * (.03 * smoothstep(.1, .9, rn) + .06 * rimW);
  float light = glint(turn, rn, r, -2.243, .52, .76, .06) * .72 + glint(turn, rn, r, .977, .3, .74, .045) * .4;
  return over(body, vec3(.97, .99, 1.), light * smoothstep(5., 14., r / unit));
}
void main() {
  vec2 h = halfs, f = clamp(at / h, -1., 1.);
  h += bow * (1. - f.yx * f.yx);
  float r = min(corner, min(h.x, h.y)), d = inside(at, h, r), d1 = d - .4 * unit;
  float along = (at.x - at.y) / (90. * unit);
  vec4 shade = over(vec4(0.), vec3(.01, .1, .15), .42 * smoothstep(-6. * unit, 0., d));
  vec4 body = mixed(outer, inner, smoothstep(0., r * .9, d1));
  if (knobKind.z > 0.) {
    // Liquid from the left end up to the bubble's far side.
    vec2 room = h - 2.6 * unit;
    float end = knob.x + knob.z, start = -room.x;
    vec2 lh = vec2(max((end - start) * .5, 0.), room.y);
    float ld = inside(at - vec2((end + start) * .5, 0.), lh, min(lh.x, lh.y));
    vec3 c = mix(sunOuter.rgb * .82, sunOuter.rgb, smoothstep(0., room.y * .8, ld));
    body = over(body, c, .96 * knobKind.z * smoothstep(-px, px, ld));
  }
  body = film(body, max(d1, 0.), r, turnOf(at, h, r), seed + along, warm);
  colour = mix(shade, body, smoothstep(-px, px, d1));
  if (knobKind.x > .5) {
    vec2 kp = at - knob.xy; float kr = min(knob.z, knob.w), kd = inside(kp, knob.zw, kr), sun = knobKind.y;
    colour = over(colour, vec3(0., .07, .1), .4 * smoothstep(-4. * unit, 0., kd));
    vec4 k = mixed(mix(vec4(.62, .76, .8, .96), sunOuter, sun), mix(vec4(.86, .93, .95, .95), sunInner, sun), smoothstep(0., kr * .8, kd));
    // A ball has a round spot of light; on something this small the film's own is a scratch.
    k = over(k, vec3(1.), .6 * (1. - sun) * (1. - smoothstep(.6, 1., length((kp / kr - vec2(-.34, -.4)) / vec2(.27, .2)))));
    k = film(k, max(kd, 0.), kr, turnOf(kp, knob.zw, kr), seed, sun * .55);
    colour = mix(colour, k, smoothstep(-px, px, kd));
  }
}`;

const FOAM_VERTEX = `#version 300 es
uniform vec2 uSize; out vec2 at;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = corner * uSize;
  gl_Position = vec4(corner.x * 2. - 1., 1. - corner.y * 2., 0., 1.);
}`;

type Uniforms = Record<string, WebGLUniformLocation | null>;
const NAMES =
  'size halfs bow corner unit seed lit warm inner outer sunInner sunOuter pale knob knobKind'.split(
    ' ',
  );

export class KitPainter {
  readonly sheet: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private at: Uniforms = {};
  /** The programs: of the parts, and of foam, which is made when some is to be painted. */
  private parts: WebGLProgram | null = null;
  private foam: WebGLProgram | null = null;
  private readonly cells = new Float32Array(FOAM_MOST * 4);
  private readonly kinds = new Float32Array(FOAM_MOST * 4);
  /** Null when this browser cannot draw the parts: they then keep their plain CSS look. */
  static make(): KitPainter | null {
    try {
      return new KitPainter();
    } catch {
      return null;
    }
  }
  private constructor() {
    this.sheet = document.createElement('canvas');
    // Whose context this is, for the browser tests that count them.
    this.sheet.dataset.kitSheet = '';
    const gl = this.sheet.getContext('webgl2', { antialias: false });
    if (!gl) throw new Error('kit: no WebGL 2');
    this.gl = gl;
    try {
      this.prepare();
    } catch (problem) {
      this.release();
      throw problem;
    }
  }
  /** Gives the context back at once; the browser would else keep it until it clears its memory. */
  release() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.sheet.width = this.sheet.height = 0;
  }
  private build(vertex: string, fragment: string) {
    const { gl } = this,
      program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`kit: ${gl.getProgramInfoLog(program)}`);
    return program;
  }
  private prepare() {
    const { gl } = this,
      program = (this.parts = this.build(VERTEX, FRAGMENT));
    gl.useProgram(program);
    this.at = Object.fromEntries(NAMES.map((name) => [name, gl.getUniformLocation(program, name)]));
    gl.uniform4f(this.at.sunInner!, ...KIT_LOOKS.smoked.sun.inner);
    gl.uniform4f(this.at.sunOuter!, ...KIT_LOOKS.smoked.sun.outer);
  }
  /** A clear sheet of at least this size, for drawing with `program`. */
  private lay(width: number, height: number, program: WebGLProgram) {
    const { gl, sheet } = this;
    if (sheet.width < width) sheet.width = width;
    if (sheet.height < height) sheet.height = height;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
  }
  /**
   * Paints a lump of foam, its middle at `x`, `y` of a picture of `width` x `height` (CSS pixels), at
   * the sheet's top left; null while the context is lost.
   */
  paintFoam(
    foam: Foam,
    { width, height, x, y }: { width: number; height: number; x: number; y: number },
    dpr: number,
  ): KitSpot | null {
    const { gl, sheet } = this;
    if (gl.isContextLost()) return null;
    this.foam ??= this.build(FOAM_VERTEX, FOAM_FRAGMENT);
    const program = this.foam,
      spot = { x: 0, y: 0, width: Math.round(width * dpr), height: Math.round(height * dpr) },
      at = (name: string) => gl.getUniformLocation(program, name);
    this.lay(spot.width, spot.height, program);
    gl.viewport(0, sheet.height - spot.height, spot.width, spot.height);
    foamLists(foam, x, y, dpr, this.cells, this.kinds);
    gl.uniform2f(at('uSize'), spot.width, spot.height);
    gl.uniform4fv(at('uCells'), this.cells);
    gl.uniform4fv(at('uKinds'), this.kinds);
    gl.uniform3f(at('uPale'), ...(KIT_LOOKS.clear.water.edge as KitColour));
    gl.uniform1f(at('uUnit'), foamUnit(foam, dpr));
    gl.uniform1f(at('uTime'), 0);
    gl.uniform1f(at('uAlpha'), 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return spot;
  }
  /** Paints the shapes and says where on the sheet each one is; null while the context is lost. */
  paint(shapes: readonly KitShape[], dpr: number): KitSpot[] | null {
    const { gl, sheet } = this;
    if (gl.isContextLost()) return null;
    const { spots, width, height } = layOut(shapes.map((shape) => pictureSize(shape, dpr)));
    this.lay(width, height, this.parts!);
    for (const [i, spot] of spots.entries()) {
      gl.viewport(spot.x, sheet.height - spot.y - spot.height, spot.width, spot.height);
      this.draw(shapes[i]!, spot, dpr);
    }
    return spots;
  }
  private draw(shape: KitShape, spot: KitSpot, dpr: number) {
    const { gl, at } = this,
      { look, knob, sway, scale } = shape,
      k = scale * dpr,
      halfWidth = (shape.width * scale) / 2,
      halfHeight = (shape.height * scale) / 2,
      round = Math.min(halfWidth, halfHeight),
      // A small part bows less than a big one, so that neighbours do not run into each other.
      bow = Math.min(look.bow, Math.max(1, round * 0.05)),
      wobble = sway * look.jelly;
    gl.uniform2f(at.size!, spot.width, spot.height);
    gl.uniform2f(at.halfs!, halfWidth * dpr, halfHeight * dpr);
    gl.uniform2f(at.bow!, (bow + wobble) * dpr, (bow - wobble) * dpr);
    gl.uniform1f(at.corner!, Math.min(look.corner ?? round, round) * dpr);
    // Small parts have a finer edge.
    gl.uniform1f(at.unit!, dpr * (round < 9 ? 0.6 : round < 20 ? 0.8 : 1));
    gl.uniform1f(at.seed!, shape.seed);
    gl.uniform1f(at.lit!, shape.lit);
    gl.uniform1f(at.warm!, look.warm);
    gl.uniform4f(at.inner!, ...look.inner);
    gl.uniform4f(at.outer!, ...look.outer);
    gl.uniform3f(at.pale!, ...(look.edge as KitColour));
    gl.uniform4f(
      at.knob!,
      (knob?.x ?? 0) * k,
      0,
      (knob?.halfWidth ?? 1) * k,
      (knob?.halfHeight ?? 1) * k,
    );
    gl.uniform3f(at.knobKind!, knob ? 1 : 0, knob?.sun ? 1 : 0, knob?.liquid ?? 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
