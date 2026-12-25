// One lump of soap foam: bubbles that press together share a flat wall, as real foam does. Each bubble
// is a circle cut by the walls it shares; growing or popping one moves the walls of its neighbours.
// `Foam` moves them, `FoamPainter` draws them with one small shader.
import { FILM, makeProgram } from './film';
import { SMOKED } from './looks';

export interface Seat {
  id: string;
  /** Middle and radius at rest, before scaling. */
  x: number;
  y: number;
  r: number;
  /** The main action: a warm rim. */
  warm?: boolean;
  /** The button that lies on it; without one it is only there to pop. */
  node?: HTMLElement;
}
export interface Cell {
  seat: Seat;
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  vr: number;
  /** Seconds until it grows back. */
  gone: number;
  beat: number;
  /** 0 to 1 while the pointer or the keyboard is on it. */
  lit: number;
}
const STEPS = 48;
const COS = Float32Array.from({ length: STEPS }, (_, i) => Math.cos((i / STEPS) * Math.PI * 2));
const SIN = Float32Array.from({ length: STEPS }, (_, i) => Math.sin((i / STEPS) * Math.PI * 2));
/** The most bubbles one lump can have (the size of the shader's list). */
const MOST = 24;

export class Foam {
  readonly cells: Cell[];
  scale = 1;
  dx = 0;
  dy = 0;

  constructor(seats: Seat[]) {
    if (seats.length > MOST) throw new Error(`foam: at most ${MOST} bubbles`);
    this.cells = seats.map((seat, i) => ({
      seat,
      x: 0,
      y: 0,
      r: 0,
      vx: 0,
      vy: 0,
      vr: 0,
      gone: 0,
      beat: i * 1.7,
      lit: 0,
    }));
  }
  layout(scale: number, dx: number, dy: number) {
    Object.assign(this, { scale, dx, dy });
  }
  /** Puts every bubble at rest at once. */
  settle() {
    for (const cell of this.cells) {
      const { x, y, r } = cell.seat;
      Object.assign(cell, {
        x: x * this.scale + this.dx,
        y: y * this.scale + this.dy,
        r: r * this.scale,
        vx: 0,
        vy: 0,
        vr: 0,
        gone: 0,
      });
    }
  }
  /** `pointer` is in the foam's own pixels, or null when there is none. */
  step(dt: number, now: number, pointer: { x: number; y: number } | null, calm: boolean) {
    const s = Math.min(dt, 0.033);
    for (const cell of this.cells) {
      const { seat } = cell;
      const sway = calm ? 0 : 3;
      let gx = seat.x * this.scale + this.dx + Math.sin(now * 0.0009 + cell.beat) * sway,
        gy = seat.y * this.scale + this.dy + Math.cos(now * 0.0011 + cell.beat * 1.4) * sway,
        gr = seat.r * this.scale;
      if (pointer) {
        const dx = pointer.x - gx,
          dy = pointer.y - gy;
        if (Math.hypot(dx, dy) < gr * 1.5) {
          gx += dx * 0.05;
          gy += dy * 0.05;
        }
      }
      const { node } = seat,
        lit = node?.matches(':hover, :focus-visible') ?? false;
      if (node?.matches(':active')) gr *= 0.94;
      else if (lit) gr *= 1.08;
      cell.lit += ((lit ? 1 : 0) - cell.lit) * (1 - Math.exp(-12 * s));
      if (cell.gone > 0) {
        cell.gone -= dt;
        gr = 0;
      }
      cell.vx = (cell.vx + (gx - cell.x) * 150 * s) * Math.exp(-9 * s);
      cell.vy = (cell.vy + (gy - cell.y) * 150 * s) * Math.exp(-9 * s);
      cell.vr = (cell.vr + (gr - cell.r) * 190 * s) * Math.exp(-16 * s);
      cell.x += cell.vx * s;
      cell.y += cell.vy * s;
      cell.r = Math.max(0, cell.r + cell.vr * s);
    }
  }
  /** Bursts one; its neighbours fall into the hole. */
  pop(cell: Cell, back: number) {
    for (const other of this.cells) {
      const dx = cell.x - other.x,
        dy = cell.y - other.y,
        d = Math.hypot(dx, dy) || 1;
      if (other === cell || d > (cell.r + other.r) * 1.15) continue;
      other.vx += (dx / d) * cell.r * 3.4;
      other.vy += (dy / d) * cell.r * 3.4;
    }
    Object.assign(cell, { r: 0, vr: 0, gone: back });
  }
  at(x: number, y: number) {
    return this.cells.find((cell) => cell.r > 4 && Math.hypot(cell.x - x, cell.y - y) < cell.r);
  }
  /** The middle of what the walls leave of a bubble, from its own middle. */
  private middle(cell: Cell) {
    const walls = this.cells.flatMap((other) => {
      const dx = other.x - cell.x,
        dy = other.y - cell.y,
        d = Math.hypot(dx, dy) || 1;
      if (other === cell || other.r < 1 || d >= cell.r + other.r) return [];
      return [[dx / d, dy / d, (d * d + cell.r ** 2 - other.r ** 2) / (2 * d)] as const];
    });
    let mx = 0,
      my = 0;
    for (let i = 0; i < STEPS; i++) {
      let reach = cell.r;
      for (const [wx, wy, wall] of walls) {
        const along = COS[i]! * wx + SIN[i]! * wy;
        if (along > 0.01) reach = Math.min(reach, Math.max(wall, 0) / along);
      }
      mx += (COS[i]! * reach) / STEPS;
      my += (SIN[i]! * reach) / STEPS;
    }
    return { x: mx, y: my };
  }
  /** Lays the buttons on their bubbles; `x`, `y` is where the foam's own middle lies. */
  seatButtons(x: number, y: number) {
    for (const cell of this.cells) {
      const { seat, r } = cell;
      if (!seat.node) continue;
      const { style } = seat.node,
        m = this.middle(cell);
      style.setProperty('--d', (r * 2).toFixed(1));
      style.opacity = r < seat.r * this.scale * 0.5 ? '0' : '1';
      style.transform = `translate(${(x + cell.x + m.x - r).toFixed(1)}px, ${(y + cell.y + m.y - r).toFixed(1)}px)`;
    }
  }
}

const VERTEX = `#version 300 es
uniform vec4 box; uniform vec2 size; out vec2 at;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = mix(box.xy, box.zw, corner);
  gl_Position = vec4(at / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 cells[${MOST}]; // x, y, radius, lit
uniform vec2 kinds[${MOST}]; // has a button, is the main action
uniform int count; uniform float px; uniform float time; uniform float unit;
in vec2 at; out vec4 colour;
${FILM}
void main() {
  // The bubble that owns this place: the one it lies deepest in, by the power of the circle.
  // Liquid also hangs in the corners outside, where bubbles meet: a soft sum over all of them.
  int own = -1; float best = 1e9, wet = 0., soft = 4. * unit;
  for (int i = 0; i < count; i++) {
    vec4 c = cells[i]; if (c.z < 1.) continue;
    vec2 v = at - c.xy; float power = dot(v, v) - c.z * c.z;
    wet += exp(min((c.z - length(v)) / soft, 20.));
    if (power < best) { best = power; own = i; }
  }
  wet = log(max(wet, 1e-6)) * soft;
  if (own < 0) { colour = vec4(0.); return; }
  vec4 c = cells[own]; vec2 v = at - c.xy;
  float r = c.z, l = length(v), edge = r - l;
  if (wet < -6. * unit) { colour = vec4(0.); return; }
  // The way to the nearest wall, with round corners where walls meet.
  float round = min(r * .05, 7. * unit), sum = exp(-edge / round);
  for (int j = 0; j < count; j++) {
    vec4 o = cells[j]; if (j == own || o.z < 1.) continue;
    float apart = distance(o.xy, c.xy); if (apart >= r + o.z) continue;
    vec2 w = at - o.xy;
    sum += exp(-((dot(w, w) - o.z * o.z) - best) / (2. * apart) / round);
  }
  float d = -log(sum) * round, d1 = d - 1.1 * unit;
  vec2 kind = kinds[own]; float turn = atan(v.y, v.x);

  // The liquid in the seams, and a soft dark line round the lump.
  vec4 seen = vec4(0.);
  seen = over(seen, vec3(.02, .13, .2), .4 * smoothstep(-5. * unit, 0., wet));
  float thick = clamp(-d1 / (5. * unit), 0., 1.);
  seen = over(seen, mix(vec3(.56, .7, .75), vec3(.12, .25, .3), thick), .66 * smoothstep(-px, px, wet));

  // Dark water inside, so that what floats there stands out.
  float in1 = smoothstep(-px, px, d1);
  float away = clamp(length(v + r * vec2(.2, .25)) / r, 0., 1.);
  vec4 body = vec4(0.);
  body = over(body, mix(vec3(.08, .23, .27), vec3(.045, .14, .18), away),
    mix(mix(.12, .5, kind.x), mix(.3, .74, kind.x), away));
  body = film(body, max(d1, 0.), r, turn, float(own), c.w, kind.y, unit, time);
  colour = mix(seen, body, in1);
}`;

export class FoamPainter {
  private readonly gl: WebGL2RenderingContext;
  private readonly at: Record<string, WebGLUniformLocation>;
  private readonly cells = new Float32Array(MOST * 4);
  private readonly kinds = new Float32Array(MOST * 2);
  private blank = true;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl2', { antialias: false })!;
    this.at = makeProgram(this.gl, VERTEX, FRAGMENT);
    this.gl.uniform3f(this.at.pale!, ...SMOKED.water.edge);
  }
  resize(width: number, height: number, dpr: number) {
    const w = Math.round(width * dpr),
      h = Math.round(height * dpr);
    if (this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.gl.viewport(0, 0, w, h);
  }
  /** Draws the lump with its middle at `x`, `y` and scaled by `s`, in CSS pixels. */
  draw(foam: Foam, x: number, y: number, s: number, dpr: number, now: number) {
    const { gl, at } = this,
      k = s * dpr,
      { width, height } = this.canvas;
    let [left, top, right, bottom] = [width, height, 0, 0];
    for (const [i, cell] of foam.cells.entries()) {
      const cx = x * dpr + cell.x * k,
        cy = y * dpr + cell.y * k,
        r = cell.r * k,
        edge = r + 8 * dpr;
      this.cells.set([cx, cy, r, cell.lit], i * 4);
      this.kinds.set([cell.seat.node ? 1 : 0, cell.seat.warm ? 1 : 0], i * 2);
      if (r < 1) continue;
      left = Math.min(left, cx - edge);
      right = Math.max(right, cx + edge);
      top = Math.min(top, cy - edge);
      bottom = Math.max(bottom, cy + edge);
    }
    const seen = right > 0 && left < width && bottom > 0 && top < height && right > left;
    if (!seen && this.blank) return;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.blank = !seen;
    if (!seen) return;
    gl.uniform4f(
      at.box!,
      Math.max(0, left),
      Math.max(0, top),
      Math.min(width, right),
      Math.min(height, bottom),
    );
    gl.uniform2f(at.size!, width, height);
    gl.uniform4fv(at.cells!, this.cells);
    gl.uniform2fv(at.kinds!, this.kinds);
    gl.uniform1i(at.count!, foam.cells.length);
    gl.uniform1f(at.px!, 0.75);
    gl.uniform1f(at.unit!, dpr * Math.max(0.75, Math.min(foam.scale, 1.3)));
    gl.uniform1f(at.time!, now / 1000);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
