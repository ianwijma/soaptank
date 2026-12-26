import { FOAM_MOST, type Foam } from '../menu-foam';

/**
 * How foam looks, for both who draw it: the reef's renderer (home, `photoreal/menu-foam-view.ts`) and
 * the UI kit's painter (the pause screen). The vertex shader gives `at`, the place in device pixels.
 *
 * All lengths are device pixels. The film is that of the UI kit (`painter.ts`), here on bubbles that
 * share walls.
 */
export const FOAM_FRAGMENT = `#version 300 es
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

/** Fills the shader's lists for a lump whose middle is at `x`, `y` (CSS pixels). */
export function foamLists(
  foam: Foam,
  x: number,
  y: number,
  pixelRatio: number,
  cells: Float32Array,
  kinds: Float32Array,
) {
  cells.fill(0);
  for (const [i, { seat, ...cell }] of foam.cells.entries()) {
    cells.set([(x + cell.x) * pixelRatio, (y + cell.y) * pixelRatio, cell.r * pixelRatio], i * 4);
    cells[i * 4 + 3] = cell.lit;
    kinds.set([seat.button ? 1 : 0, seat.warm ? 1 : 0, 0, 0], i * 4);
  }
}
/** How thick its lines are (device pixels), as the lump's own size asks. */
export const foamUnit = (foam: Foam, pixelRatio: number) =>
  pixelRatio * Math.max(0.75, Math.min(foam.scale, 1.3));
