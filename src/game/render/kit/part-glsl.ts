/**
 * One part of the UI kit as a shader, for `at` from the part's middle: used by the kit's painter for the
 * page and by the game's renderer for its HUD (`hud-glass`).
 *
 * All lengths are device pixels. The film is that of the tank bubbles
 * (`photoreal/film-shader-source.ts`) without a team's colour: a soft uneven edge, a thin line on the
 * lit side, a breath of interference and two small glints.
 */
export const KIT_FRAGMENT = `#version 300 es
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
