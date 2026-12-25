// PROTOTYPE (decision 298): three design options for the Massive Cannon's charge in the photoreal
// look, to choose from. Drawing only. Off unless `window.__soaptankCharge` names an option.
// One quad and one draw call per charging cannon; nothing is allocated while it charges.

import { Container, Geometry, GlProgram, Mesh, Shader, Texture, type TextureSource } from 'pixi.js';
import {
  FILM_ANGLE,
  FILM_PART,
  FILM_STRIDE,
  type FilmMatrix,
  type FilmTank,
} from '../tank-film-hook';

export type ChargeOption = 'a' | 'b' | 'c';

declare global {
  interface Window {
    /** Prototype only: which charge design is drawn. */
    __soaptankCharge?: ChargeOption;
  }
}

/** The shot leaves this many steps after the trigger; the release is drawn for a few more. */
const SHOT_STEP = 26;
const RELEASE_STEPS = 9;
/** The charge sits this far ahead of the part's centre, where the shot starts. */
const AHEAD = 34;
const CANNON = 3008;

const VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uPlace;
out vec2 vP;
out vec2 vL;
void main() {
    // Cannon units: x along the barrel from the charge's centre, y across.
    vec2 p = vec2(mix(-84.0, 68.0, aPosition.x * 0.5 + 0.5), aPosition.y * 62.0);
    vec2 layer = uPlace.xy + uPlace.zw * p.x + vec2(-uPlace.w, uPlace.z) * p.y;
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((m * vec3(layer, 1.0)).xy, 0.0, 1.0);
    vP = p;
    vL = layer;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vP;
in vec2 vL;
out vec4 finalColor;
uniform sampler2D uBg;
uniform vec4 uView;
uniform vec4 uPlace;
// x charge 0..1, y release 0..1 (-1 before the shot), z time in steps, w option
uniform vec4 uState;
// x side (0 player, 1 enemy), y world light, z lens on
uniform vec4 uTeam;

const float TAU = 6.2831853;
float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
// Premultiplied "over" and plain added light.
void over(inout vec4 c, vec3 rgb, float a) { a = clamp(a, 0.0, 1.0); c = vec4(rgb * a, a) + c * (1.0 - a); }
void light(inout vec4 c, vec3 rgb, float k) { c.rgb += rgb * max(k, 0.0); }
float disc(float d, float r, float aa) { return 1.0 - smoothstep(r - aa, r + aa, d); }
float ring(float d, float r, float w) { float x = (d - r) / w; return exp(-x * x); }

vec3 deepC() { return uTeam.x > 0.5 ? vec3(0.93, 0.16, 0.52) : vec3(0.06, 0.40, 0.98); }
vec3 paleC() { return uTeam.x > 0.5 ? vec3(1.00, 0.62, 0.82) : vec3(0.52, 0.80, 1.00); }

vec3 bgAt(vec2 layer) { return texture(uBg, (layer + uView.xy) / uView.zw).rgb; }

// One small soap bubble: pale rim in the side colour, a thin fill and a window glint.
void bead(inout vec4 c, vec2 p, vec2 at, float r, float a, float aa) {
    vec2 q = p - at;
    float d = length(q);
    float in_ = disc(d, r, aa);
    float n = clamp(d / max(r, 0.1), 0.0, 1.0);
    over(c, mix(paleC(), deepC(), n), in_ * a * (0.12 + 0.75 * n * n * n));
    over(c, vec3(1.0), disc(length(q - vec2(-0.32, -0.38) * r), r * 0.24, aa) * a * 0.95);
    light(c, vec3(1.0), ring(d, r * 0.93, max(aa, r * 0.06)) * a * 0.25 * in_);
}

// A: a soap bubble that swells, with light building inside; it bursts when the shot leaves.
void optionA(inout vec4 c, vec2 p, float aa, float k, float rel, float t) {
    float e = 1.0 - (1.0 - k) * (1.0 - k);
    float d = length(p);
    float th = atan(p.y, p.x);
    if (rel < 0.0) {
        float wob = 0.006 + 0.010 * k * k;
        float R = mix(11.0, 36.0, e) * (1.0 + wob * sin(3.0 * th + t * 0.9) + wob * 0.6 * sin(5.0 * th - t * 1.3));
        float inside = disc(d, R, aa);
        float n = clamp(d / R, 0.0, 1.0);
        // Film: nearly clear in the middle, the side colour thick towards the rim.
        float fr = pow(n, 4.0);
        over(c, mix(paleC(), deepC(), n * n), inside * (0.06 + 0.12 * k));
        over(c, deepC(), inside * 0.80 * fr);
        vec3 film = 0.5 + 0.5 * cos(TAU * (vec3(0.0, 0.33, 0.66) + n * 1.6 + 0.18 * sin(2.0 * th + t * 0.25) + p.y * 0.012));
        light(c, film, inside * smoothstep(0.55, 0.95, n) * 0.30);
        // A side-colour edge that reads on pale water, a bright line just inside it.
        over(c, deepC(), ring(d, R - 0.8, 1.1) * 0.95);
        over(c, mix(paleC(), vec3(1.0), 0.5), ring(d, R - 2.8, 0.9) * 0.8);
        // The light inside: a hot core that grows and starts to flicker.
        float flick = 1.0 + 0.16 * k * sin(t * 2.4);
        float core = mix(2.0, 13.0, k * k) * flick;
        over(c, mix(deepC(), paleC(), 0.45), exp(-d * d / (core * core * 3.6)) * min(1.0, 0.35 + k) * inside);
        over(c, vec3(1.0), exp(-d * d / (core * core * 0.75)) * smoothstep(0.02, 0.4, k));
        float rays = pow(abs(sin(th * 4.0 + t * 0.12)), 18.0);
        light(c, paleC(), rays * smoothstep(0.45, 1.0, k) * inside * (1.0 - n) * 0.9);
        // Window glints.
        vec2 g = p - vec2(-0.42, -0.50) * R;
        g = mat2(0.78, -0.62, 0.62, 0.78) * g;
        over(c, vec3(1.0), disc(length(g / vec2(1.0, 2.6)), R * 0.11, aa) * 0.9);
        over(c, vec3(1.0), disc(length(p - vec2(0.50, 0.52) * R), R * 0.06, aa) * 0.6);
    } else {
        float out_ = 1.0 - (1.0 - rel) * (1.0 - rel);
        float fade = 1.0 - rel;
        float R = mix(36.0, 54.0, out_);
        // The torn film: broken arcs flying apart.
        float torn = smoothstep(-0.2 + rel * 1.3, 0.1 + rel * 1.3, sin(th * 7.0 + 1.3) * 0.5 + 0.5 + 0.15);
        over(c, deepC(), ring(d, R, 3.0 * fade + 0.8) * torn * fade);
        for (int i = 0; i < 14; i++) {
            float fi = float(i);
            float a = fi / 14.0 * TAU + hash(fi) * 0.4;
            vec2 at = vec2(cos(a), sin(a)) * mix(30.0, 50.0 + 10.0 * hash(fi + 7.0), out_);
            bead(c, p, at, (2.0 + 2.6 * hash(fi + 3.0)) * (0.5 + 0.5 * fade), fade, aa);
        }
        over(c, paleC(), exp(-d * d / 520.0) * fade * fade * 0.9);
        over(c, vec3(1.0), exp(-d * d / 130.0) * fade * fade);
    }
}

// B: the water around is drawn into one point, which swells into a dense ball of light.
void optionB(inout vec4 c, vec2 p, float aa, float k, float rel, float t) {
    float d = length(p);
    float th = atan(p.y, p.x);
    if (rel < 0.0) {
        float R = mix(3.0, 17.0, pow(k, 0.8));
        // Contracting pressure rings, bending the ground behind them.
        for (int i = 0; i < 2; i++) {
            float ph = fract(t * 0.055 + float(i) * 0.5);
            float r = mix(52.0, R, ph * ph);
            float a = smoothstep(0.0, 0.35, ph) * (0.35 + 0.65 * k);
            float w = ring(d, r, 2.2);
            vec3 bent = bgAt(vL + normalize(p + 1e-3) * (d - r) * -3.0);
            over(c, bent, w * a * uTeam.z);
            over(c, paleC(), ring(d, r, 1.3) * a * 0.75);
            over(c, deepC(), ring(d, r - 2.4, 1.2) * a * 0.55);
        }
        // Streaks and droplets rushing in.
        const float N = 16.0;
        float seg = floor((th + 3.14159265) / TAU * N);
        float h = hash(seg + 1.0);
        float mid = (seg + 0.5 + (h - 0.5) * 0.4) / N * TAU - 3.14159265;
        vec2 dir = vec2(cos(mid), sin(mid));
        float along = dot(p, dir);
        float across = abs(dot(p, vec2(-dir.y, dir.x)));
        float ph = fract(h * 7.0 + t * (0.06 + 0.02 * h));
        float head = mix(56.0, R * 0.9, ph * ph);
        float tail = 8.0 + 14.0 * ph;
        float s = clamp((along - head) / tail, 0.0, 1.0);
        float body = disc(across, mix(2.1, 0.3, s), aa) * step(head, along) * (1.0 - step(head + tail, along));
        float on = step(h, 0.45 + 0.55 * k) * smoothstep(0.0, 0.2, ph);
        over(c, mix(paleC(), deepC(), s), body * (1.0 - s) * on);
        over(c, vec3(1.0), disc(length(p - dir * head), 1.7, aa) * on);
        // The ball.
        float beat = 1.0 + 0.09 * k * sin(t * (1.4 + 1.4 * k));
        float Rb = R * beat;
        over(c, deepC(), exp(-max(d - Rb, 0.0) * max(d - Rb, 0.0) / (30.0 + 90.0 * k)) * 0.55);
        float n = clamp(d / Rb, 0.0, 1.0);
        over(c, mix(vec3(1.0), mix(paleC(), deepC(), smoothstep(0.55, 0.95, n)), smoothstep(0.15, 0.65, n)), disc(d, Rb, aa));
        over(c, vec3(1.0), disc(length(p - vec2(-0.36, -0.42) * Rb), Rb * 0.15, aa) * 0.8);
        // Small arcs of light crawling round it.
        float arc = pow(max(sin(th * 3.0 + t * 0.7 + sin(th * 7.0 - t)), 0.0), 8.0);
        light(c, paleC(), ring(d, Rb * 1.3 + 1.5 * sin(th * 11.0 + t * 2.0), 1.1) * arc * k);
    } else {
        float out_ = 1.0 - (1.0 - rel) * (1.0 - rel);
        float fade = 1.0 - rel;
        over(c, deepC(), ring(d, mix(22.0, 58.0, out_), 4.0 * fade + 0.8) * min(1.0, fade * 1.5));
        over(c, paleC(), ring(d, mix(14.0, 46.0, out_), 2.0) * fade);
        float spikes = pow(abs(cos(th * 4.0)), 24.0);
        over(c, mix(vec3(1.0), paleC(), rel), spikes * exp(-d / (8.0 + 30.0 * out_)) * fade);
        over(c, vec3(1.0), exp(-d * d / (200.0 * fade + 1.0)) * fade);
    }
}

// C: the gun heats up: its rings light one after the other and the water at the muzzle boils.
void optionC(inout vec4 c, vec2 p, float aa, float k, float rel, float t) {
    float fade = rel < 0.0 ? 1.0 : 1.0 - rel;
    float heat = rel < 0.0 ? 0.14 + 0.86 * k : 1.0;
    float cool = rel < 0.0 ? 1.0 : fade * fade;
    // Three hot bands on the barrel, from the back to the front.
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float x = -34.0 + fi * 11.0;
        float on = smoothstep(fi * 0.26, fi * 0.26 + 0.2, heat) * cool;
        float h = 15.0 - fi * 1.0;
        vec2 q = vec2(p.x - x - 2.0 * (1.0 - (p.y * p.y) / (h * h)), max(abs(p.y) - h, 0.0));
        float d = length(q);
        over(c, deepC(), exp(-d * d / 22.0) * on * 0.75);
        over(c, mix(paleC(), vec3(1.0), heat * 0.6), exp(-d * d / 4.0) * on);
    }
    // A glow along the whole barrel.
    over(c, deepC(), exp(-pow((p.x + 22.0) / 24.0, 2.0) - pow(p.y / 17.0, 2.0)) * heat * heat * 0.38 * cool);
    // The boiling water: bubbles born at the muzzle, swelling into a foam ball.
    float R = mix(8.0, 33.0, k);
    over(c, deepC(), exp(-dot(p, p) / (R * R * 0.6)) * heat * 0.45 * fade);
    for (int i = 0; i < 30; i++) {
        float fi = float(i);
        float born = fi / 30.0 * 0.85;
        float grow = clamp((heat - born) * 3.5, 0.0, 1.0);
        if (grow <= 0.0) continue;
        float a = fi * 2.39996 + 0.35 * sin(t * 0.22 + fi);
        float rr = sqrt(hash(fi + 2.0)) * R * (0.85 + 0.15 * sin(t * 0.5 + fi * 3.0));
        vec2 at = vec2(cos(a), sin(a)) * rr;
        float size = (2.6 + 5.2 * hash(fi + 11.0) * (0.4 + 0.6 * k)) * grow;
        if (rel >= 0.0) {
            float out_ = 1.0 - (1.0 - rel) * (1.0 - rel);
            // Blown apart: a lane opens for the slug.
            at *= 1.0 + out_ * 0.7;
            at.y += sign(at.y + 1e-3) * out_ * 14.0;
            at.x += out_ * 8.0;
            size *= 0.5 + 0.5 * fade;
        }
        bead(c, p, at, size, sqrt(fade), aa);
    }
    float core = mix(1.0, 11.0, heat * heat) * (1.0 + 0.2 * sin(t * 2.7));
    over(c, paleC(), exp(-dot(p, p) / (core * core * 2.4)) * heat * cool);
    over(c, vec3(1.0), exp(-dot(p, p) / (core * core * 0.6)) * heat * cool);
}

void main() {
    vec2 p = vP;
    float aa = max(fwidth(p.x), fwidth(p.y)) * 0.75 + 1e-3;
    float k = uState.x, rel = uState.y, t = uState.z;
    vec4 c = vec4(0.0);
    if (uState.w < 0.5) optionA(c, p, aa, k, rel, t);
    else if (uState.w < 1.5) optionB(c, p, aa, k, rel, t);
    else optionC(c, p, aa, k, rel, t);
    // Nothing reaches the quad's edge.
    vec2 m = min(p - vec2(-84.0, -62.0), vec2(68.0, 62.0) - p);
    finalColor = c * smoothstep(0.0, 6.0, min(m.x, m.y)) * smoothstep(0.0, 0.08, k + max(rel, 0.0) + 0.04);
}`;

interface Quad {
  mesh: Mesh<Geometry, Shader>;
  shader: Shader;
}

export class CannonCharge {
  readonly root = new Container();
  private readonly geometry = new Geometry({
    attributes: { aPosition: [-1, -1, 1, -1, 1, 1, -1, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  private readonly quads: Quad[] = [];
  private used = 0;
  private background: TextureSource = Texture.WHITE.source;
  private view: [number, number, number, number] = [0, 0, 1, 1];
  private light = 1;
  private lens = false;

  setScene(
    background: TextureSource,
    lens: boolean,
    view: [number, number, number, number],
    light: number,
  ) {
    this.background = background;
    this.lens = lens;
    this.view = view;
    this.light = light;
  }

  begin() {
    this.used = 0;
  }

  end() {
    for (let i = this.used; i < this.quads.length; i++) this.quads[i]!.mesh.visible = false;
  }

  addTank(tank: FilmTank, matrix: FilmMatrix, circles: Float64Array, count: number) {
    const option = window.__soaptankCharge;
    if (!option || !tank.guns || !tank.design || tank.artAge === undefined) return;
    for (const gun of tank.guns) {
      const play = gun.mountedPlay;
      if (gun.part.type !== CANNON || !play) continue;
      const elapsed = tank.artAge + 1 - play.age;
      if (elapsed < 0 || elapsed >= SHOT_STEP + RELEASE_STEPS) continue;
      const index = tank.design.parts.findIndex((part) => part.key === gun.part.key);
      let at = -1;
      for (let i = 0; i < count && at < 0; i++)
        if (circles[i * FILM_STRIDE + FILM_PART] === index) at = i;
      if (at < 0) continue;
      const angle = circles[at * FILM_STRIDE + FILM_ANGLE]!,
        part = tank.design.parts[index]!,
        size = part.scale || 1,
        cos = Math.cos(angle),
        sin = Math.sin(angle),
        x = (part.x ?? 0) + cos * AHEAD * size,
        y = (part.y ?? 0) + sin * AHEAD * size;
      const quad = this.quad();
      const uniforms = quad.shader.resources.chargeUniforms.uniforms;
      (uniforms.uPlace as Float32Array).set([
        matrix.a * x + matrix.c * y + matrix.tx,
        matrix.b * x + matrix.d * y + matrix.ty,
        (matrix.a * cos + matrix.c * sin) * size,
        (matrix.b * cos + matrix.d * sin) * size,
      ]);
      (uniforms.uState as Float32Array).set([
        Math.min(1, elapsed / (SHOT_STEP - 1)),
        elapsed < SHOT_STEP ? -1 : (elapsed - SHOT_STEP + 1) / (RELEASE_STEPS + 1),
        elapsed,
        option === 'a' ? 0 : option === 'b' ? 1 : 2,
      ]);
      (uniforms.uTeam as Float32Array).set([
        tank.side === 'enemy' ? 1 : 0,
        this.light,
        this.lens ? 1 : 0,
        0,
      ]);
      (uniforms.uView as Float32Array).set(this.view);
      quad.shader.resources.uBg = this.background;
      quad.shader.resources.chargeUniforms.update();
    }
  }

  private quad() {
    let quad = this.quads[this.used];
    if (!quad) {
      const vec4 = () => ({ value: new Float32Array(4), type: 'vec4<f32>' as const });
      const shader = new Shader({
        glProgram: GlProgram.from({
          vertex: VERTEX,
          fragment: FRAGMENT,
          name: 'photoreal-cannon-charge',
          preferredVertexPrecision: 'highp',
          preferredFragmentPrecision: 'highp',
        }),
        resources: {
          uBg: Texture.WHITE.source,
          chargeUniforms: { uPlace: vec4(), uState: vec4(), uTeam: vec4(), uView: vec4() },
        },
      });
      quad = { shader, mesh: new Mesh({ geometry: this.geometry, shader }) };
      this.quads.push(quad);
      this.root.addChild(quad.mesh);
    }
    this.used++;
    quad.mesh.visible = true;
    return quad;
  }

  destroy() {
    for (const quad of this.quads) quad.shader.destroy();
    this.root.destroy({ children: true });
    this.geometry.destroy(true);
  }
}
