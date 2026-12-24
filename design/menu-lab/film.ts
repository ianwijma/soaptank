// The soap film itself: one piece of shader that the foam and every part of the kit share. It is the
// film of the tank bubbles (src/game/render/photoreal/film-shader-source.ts) without the team's
// colour: a soft uneven edge, a thin line on the lit side, a breath of interference and two glints.

/** Lays film, light and rim over `body`. All lengths are in pixels of the canvas. */
export const FILM = `
uniform vec3 pale; // the colour of an edge that is not warm
const vec3 WARM = vec3(1., .82, .5);
vec4 over(vec4 below, vec3 c, float a) { return vec4(c * a, a) + below * (1. - a); }
float glint(float turn, float rn, float r, float a0, float hw, float r0, float th, float unit) {
  float da = abs(mod(turn - a0 + 3.1416, 6.2832) - 3.1416);
  float u = clamp(da / min(hw, 16. * unit / (r0 * r)), 0., 1.), along = (1. - u * u) * (1. - u * u);
  float dr = (rn - r0) * r / clamp(th * r, 1.3 * unit, 3.2 * unit);
  return along * exp(-dr * dr);
}
// d1: how far inside the rim; r: radius of the round part here; turn: which way the rim faces;
// drift: its own place in the slow movement; lit: touched; warm: the main action.
vec4 film(vec4 body, float d1, float r, float turn, float drift, float lit, float warm, float unit, float time) {
  float rn = clamp(1. - d1 / r, 0., .999), nz = sqrt(1. - rn * rn);
  float facing = cos(turn + 2.243), high = facing * .5 + .5, near = smoothstep(-.15, .75, facing);
  float wob = 1. + .22 * sin(turn * 2. + drift + time * .2);
  float rimW = smoothstep(mix(.9, .78, high), 1., rn);
  vec3 tone = mix(pale, WARM, warm);
  body = over(body, tone, min(1., rimW * rimW * (.5 + .3 * lit + .3 * warm) * mix(.55, 1.25, high) * wob));
  float edge = exp(-pow(d1 / (1.3 * unit), 2.));
  body = over(body, mix(tone, vec3(1.), .55), min(1., edge * mix(.42, .95, near)));
  vec3 s = sin(vec3(.012857, .015709, .018571) * (300. + 70. * sin(drift + time * .25)) * nz);
  vec3 bands = s * s; bands -= dot(bands, vec3(.333));
  body.rgb += body.a * bands * (.03 * smoothstep(.1, .9, rn) + .06 * rimW);
  float light = glint(turn, rn, r, -2.243, .52, .76, .06, unit) * .72 + glint(turn, rn, r, .977, .3, .74, .045, unit) * .4;
  return over(body, vec3(.97, .99, 1.), light * smoothstep(5., 14., r / unit));
}`;

/** Builds a program and looks up its uniforms. */
export function makeProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram()!;
  for (const [type, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(`film: ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(`film: ${gl.getProgramInfoLog(program)}`);
  gl.useProgram(program);
  const at: Record<string, WebGLUniformLocation> = {};
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(program, i)!.name.replace('[0]', '');
    at[name] = gl.getUniformLocation(program, name)!;
  }
  return at;
}
