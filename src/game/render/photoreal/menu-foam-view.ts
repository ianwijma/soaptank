import { Geometry, GlProgram, Mesh, Shader } from 'pixi.js';
import { KIT_LOOKS } from '../kit/tones';
import { FOAM_MOST, type ShownFoam } from '../menu-foam';

/** Room round the lump for the liquid at its edge, CSS pixels. */
const EDGE = 8;

const VERTEX = `#version 300 es
in vec2 aPosition; out vec2 at;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform vec4 uBox;
void main() {
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.)).xy, 0., 1.);
  at = uBox.xy + aPosition * uBox.zw;
}`;
// All lengths are device pixels. The film is that of the UI kit (`kit/painter.ts`), here on bubbles
// that share walls.
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 uCells[${FOAM_MOST}]; // x, y, radius, lit
uniform vec4 uKinds[${FOAM_MOST}]; // has a button, is the main action
uniform vec3 uPale; uniform float uUnit, uTime, uAlpha;
in vec2 at; out vec4 finalColor;
const float px = .75;
const vec3 WARM = vec3(1., .82, .5);
vec4 over(vec4 below, vec3 c, float a) { return vec4(c * a, a) + below * (1. - a); }
float glint(float turn, float rn, float r, float a0, float hw, float r0, float th) {
  float da = abs(mod(turn - a0 + 3.1416, 6.2832) - 3.1416);
  float u = clamp(da / min(hw, 16. * uUnit / (r0 * r)), 0., 1.), along = (1. - u * u) * (1. - u * u);
  float dr = (rn - r0) * r / clamp(th * r, 1.3 * uUnit, 3.2 * uUnit);
  return along * exp(-dr * dr);
}
vec4 film(vec4 body, float d1, float r, float turn, float drift, float lit, float warm) {
  float rn = clamp(1. - d1 / r, 0., .999), nz = sqrt(1. - rn * rn);
  float facing = cos(turn + 2.243), high = facing * .5 + .5, near = smoothstep(-.15, .75, facing);
  float wob = 1. + .22 * sin(turn * 2. + drift + uTime * .2);
  float rimW = smoothstep(mix(.9, .78, high), 1., rn);
  vec3 tone = mix(uPale, WARM, warm);
  body = over(body, tone, min(1., rimW * rimW * (.5 + .3 * lit + .3 * warm) * mix(.55, 1.25, high) * wob));
  float edge = exp(-pow(d1 / (1.3 * uUnit), 2.));
  body = over(body, mix(tone, vec3(1.), .55), min(1., edge * mix(.42, .95, near)));
  vec3 s = sin(vec3(.012857, .015709, .018571) * (300. + 70. * sin(drift + uTime * .25)) * nz);
  vec3 bands = s * s; bands -= dot(bands, vec3(.333));
  body.rgb += body.a * bands * (.03 * smoothstep(.1, .9, rn) + .06 * rimW);
  float light = glint(turn, rn, r, -2.243, .52, .76, .06) * .72 + glint(turn, rn, r, .977, .3, .74, .045) * .4;
  return over(body, vec3(.97, .99, 1.), light * smoothstep(5., 14., r / uUnit));
}
void main() {
  // The bubble that owns this place: the one it lies deepest in, by the power of the circle.
  // Liquid also hangs in the corners outside, where bubbles meet: a soft sum over all of them.
  int own = -1; float best = 1e9, wet = 0., soft = 4. * uUnit;
  for (int i = 0; i < ${FOAM_MOST}; i++) {
    vec4 c = uCells[i]; if (c.z < 1.) continue;
    vec2 v = at - c.xy; float power = dot(v, v) - c.z * c.z;
    wet += exp(min((c.z - length(v)) / soft, 20.));
    if (power < best) { best = power; own = i; }
  }
  wet = log(max(wet, 1e-6)) * soft;
  if (own < 0 || wet < -6. * uUnit) { finalColor = vec4(0.); return; }
  vec4 c = uCells[own]; vec2 v = at - c.xy;
  float r = c.z, edge = r - length(v);
  // The way to the nearest wall, with round corners where walls meet.
  float bend = min(r * .05, 7. * uUnit), sum = exp(-edge / bend);
  for (int j = 0; j < ${FOAM_MOST}; j++) {
    vec4 o = uCells[j]; if (j == own || o.z < 1.) continue;
    float apart = distance(o.xy, c.xy); if (apart >= r + o.z) continue;
    vec2 w = at - o.xy;
    sum += exp(-((dot(w, w) - o.z * o.z) - best) / (2. * apart) / bend);
  }
  float d = -log(sum) * bend, d1 = d - 1.1 * uUnit;
  vec2 kind = uKinds[own].xy; float turn = atan(v.y, v.x + 1e-4);

  // The liquid in the seams, and a soft dark line round the lump.
  vec4 seen = over(vec4(0.), vec3(.02, .13, .2), .4 * smoothstep(-5. * uUnit, 0., wet));
  float thick = clamp(-d1 / (5. * uUnit), 0., 1.);
  seen = over(seen, mix(vec3(.56, .7, .75), vec3(.12, .25, .3), thick), .66 * smoothstep(-px, px, wet));

  // Clear as glass (decision 303): only a breath of dark water inside, more toward the edge.
  float away = clamp(length(v + r * vec2(.2, .25)) / r, 0., 1.);
  vec4 body = over(vec4(0.), mix(vec3(.08, .23, .27), vec3(.045, .14, .18), away),
    mix(mix(.08, .1, kind.x), mix(.2, .22, kind.x), away));
  body = film(body, max(d1, 0.), r, turn, float(own), c.w, kind.y);
  finalColor = mix(seen, body, smoothstep(-px, px, d1)) * uAlpha;
}`;

/** Draws the foam as one mesh, for a stage with `scale` CSS pixels to its unit. */
export class MenuFoamView {
  private readonly geometry = new Geometry({
    attributes: { aPosition: [0, 0, 1, 0, 1, 1, 0, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  private readonly cells = new Float32Array(FOAM_MOST * 4);
  private readonly kinds = new Float32Array(FOAM_MOST * 4);
  private readonly shader = new Shader({
    glProgram: GlProgram.from({
      vertex: VERTEX,
      fragment: FRAGMENT,
      name: 'menu-foam',
      preferredVertexPrecision: 'highp',
      preferredFragmentPrecision: 'highp',
    }),
    resources: {
      foamUniforms: {
        uBox: { value: new Float32Array(4), type: 'vec4<f32>' },
        uCells: { value: this.cells, type: 'vec4<f32>', size: FOAM_MOST },
        uKinds: { value: this.kinds, type: 'vec4<f32>', size: FOAM_MOST },
        uPale: { value: new Float32Array(KIT_LOOKS.smoked.water.edge), type: 'vec3<f32>' },
        uUnit: { value: 1, type: 'f32' },
        uTime: { value: 0, type: 'f32' },
        uAlpha: { value: 1, type: 'f32' },
      },
    },
  });
  readonly root = new Mesh({ geometry: this.geometry, shader: this.shader });

  /** `unit`: how thick its lines are (device pixels); left out, as the lump's own size asks. */
  update(
    shown: Omit<ShownFoam, 'loose' | 'away'> | null,
    scale: number,
    pixelRatio: number,
    seconds: number,
    unit?: number,
  ) {
    this.root.visible = false;
    if (!shown || shown.alpha <= 0) return;
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    this.cells.fill(0);
    for (const [i, cell] of shown.foam.cells.entries()) {
      const x = shown.x + cell.x,
        y = shown.y + cell.y,
        { r, seat } = cell;
      this.cells.set([x * pixelRatio, y * pixelRatio, r * pixelRatio, cell.lit], i * 4);
      this.kinds.set([seat.button ? 1 : 0, seat.warm ? 1 : 0, 0, 0], i * 4);
      if (r * pixelRatio < 1) continue;
      left = Math.min(left, x - r - EDGE);
      top = Math.min(top, y - r - EDGE);
      right = Math.max(right, x + r + EDGE);
      bottom = Math.max(bottom, y + r + EDGE);
    }
    if (right <= left) return;
    this.root.visible = true;
    this.root.position.set(left / scale, top / scale);
    this.root.scale.set((right - left) / scale, (bottom - top) / scale);
    const group = this.shader.resources.foamUniforms,
      { uniforms } = group;
    (uniforms.uBox as Float32Array).set(
      [left, top, right - left, bottom - top].map((n) => n * pixelRatio),
    );
    uniforms.uUnit = unit ?? pixelRatio * Math.max(0.75, Math.min(shown.foam.scale, 1.3));
    uniforms.uTime = seconds;
    uniforms.uAlpha = Math.min(1, shown.alpha);
    group.update();
  }
  destroy() {
    this.root.destroy();
    this.geometry.destroy(true);
    this.shader.destroy();
  }
}
