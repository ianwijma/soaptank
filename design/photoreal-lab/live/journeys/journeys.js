/* Soap Tank, arena journeys prototype: leave -> travel -> join, four variants.
   Rendering-only. World units are game screen px at 3x stage scale (arena radius 423.75*3 = 1271).
   The film physics steps at 50 steps/s (the game's rule rate); the camera eases 9% per step like the game. */
'use strict';
/* Two ways to run:
   - the lab page (journeys/index.html): runs on load, on its own canvas #cv, with its own loop and controls;
   - hosted (the phone speed test): the page sets window.JOURNEY_HOSTED = true before loading this file, then calls
     createJourneyLab({ gl, canvas, images: { bg: [5 urls], light, dark } }) when it needs it. The host owns the canvas,
     the one WebGL2 context and the frame loop (lab.advance(seconds)); no iframe, no DOM of its own. Errors throw. */
function createJourneyLab(HOST) {
  const QS = HOST ? new URLSearchParams('') : new URLSearchParams(location.search);
  // RS: canvas px per stage px. Zoom 1 shows the game's scale: 550 game px across 825*RS canvas px.
  let RS = Math.max(1, Math.min(2, +QS.get('scale') || 1));   // render scale: 2 = the game's full 1650x1350 frame
  let W = 825 * RS, H = 675 * RS;
  const SPS = 50, DT = 1 / SPS;
  if (HOST) { W = HOST.canvas.width; H = HOST.canvas.height; RS = (2 / 3) * Math.min(W / 550, H / 450); }
  /* ---- assets: the ONLY place the background and sprite paths live (the reef is being re-rendered) ---- */
  const BG_DIR = '../../out/round3/backgrounds/';
  const BG_FILES = ['A-1.png', 'A-2.png', 'A-3.png', 'A-4.png', 'A-5.png'];   // one step deeper each (already soft; the shader adds the same light mip blur)
  const BG_AVG = [[90, 103, 97], [38, 86, 88], [2, 26, 58], [2, 16, 26], [2, 9, 18]].map(c => c.map(v => v / 255));
  // "Soap film" L1 player sprites: the light one for shallow water, the dark one for deep water.
  // units = the drawn tank's outer radius (gun tip included) in tank units; 4.5 sprite px per unit.
  const TANK_SPRITES = {
    // bake = median colour of the ground seen through the sprite's bubbles, and how much of it to swap for the real scene
    light: { src: '../../out/round2/bubbles/sprites/L1/S1-soft-A-1-colourful/player.png', aimDeg: 38, units: 38.8, bake: [0.565, 0.678, 0.69, 0.8] },
    dark: { src: '../../out/round2/bubbles/sprites/L1/S3-soft-A-5/player.png', aimDeg: 90, units: 38.9, bake: [0.082, 0.145, 0.22, 0.6] }
  };
  const R0 = 423.75 * 3;           // arena (field disc) radius in screen px at the start field
  let R = R0;                      // radius of the fields in the current journey (J1 grows it with distance)
  const TANKR = 77;                // player tank body radius at game size (J2-J4)
  const SPR = 640 * (3 / 4.5);     // sprite square in world px (4.5 px per unit in sprite, 3 in game)
  /* typical player tank outer radius (tank units = game px) by distance. Tier sizes from the game's avatars
     (catalog.ts builds): tier 1 19-41, tier 2 40-63, tier 3 64-77, tier 4 84-116, tier 5 133-142.
     The game does not tie tier to distance; this pairing is an assumption: tier 1 at the centre, tier 5 at 60. */
  const TANK_UNITS_AT = [[0, 39], [20, 64], [40, 100], [60, 138]];
  const GAP = 1400;                // open water between two fields
  let BX = 2 * R + GAP;            // centre of the next field

  /* ---- journey length by distance: the ONE place for start, end and curve (proposed, not confirmed) ---- */
  const JOURNEY_SECONDS_CENTRE = 7.0;   // at the start field
  const JOURNEY_SECONDS_FAR = 1.5;      // at WORLD_LIGHT_FAR (60 fields)
  const JOURNEY_CURVE = 1.0;            // exponent on distance before the smoothstep; 1 = the same curve as world light
  const WORLD_LIGHT_FAR = 60;           // src/game/core/world-light.ts:10
  const smooth01 = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  function journeySeconds(d) { const s = smooth01(Math.pow(Math.max(0, d) / WORLD_LIGHT_FAR, JOURNEY_CURVE)); return JOURNEY_SECONDS_CENTRE + (JOURNEY_SECONDS_FAR - JOURNEY_SECONDS_CENTRE) * s; }
  function worldLight(d) { return 1 - smooth01(d / WORLD_LIGHT_FAR); }      // as world-light.ts
  function fieldScale(d) { return Math.min(3, 1 + d / 60); }                // as field-radius.ts
  function tankUnitsAt(d) {
    const T = TANK_UNITS_AT; if (d <= T[0][0]) return T[0][1];
    for (let i = 1; i < T.length; i++) if (d <= T[i][0]) return T[i - 1][1] + (T[i][1] - T[i - 1][1]) * (d - T[i - 1][0]) / (T[i][0] - T[i - 1][0]);
    return T[T.length - 1][1];
  }
  function tankScaleAt(d) { return tankUnitsAt(d) / TANK_UNITS_AT[0][1]; }   // the whole journey (neck, own bubble, path) scales with it
  function spriteFor(d) { return worldLight(d) >= 0.5 ? TANK_SPRITES.light : TANK_SPRITES.dark; }
  const NB = 14, NP = 64;   // blobs: 0 old field, 1 own bubble, 2 new field, 3.. dimmed neighbours on the grid

  /* ------------------------------------------------------------------ GL */
  const setText = (id, s) => { if (HOST) return; const el = document.getElementById(id); if (el) el.textContent = s; };
  let gl;
  if (HOST) gl = HOST.gl;
  else {
    const cv = document.getElementById('cv');
    cv.width = W; cv.height = H; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const stageEl = document.getElementById('stage'); stageEl.style.width = W + 'px'; stageEl.style.height = H + 'px'; stageEl.style.zoom = '';
    if (RS > 1) stageEl.classList.add('big');
    gl = cv.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false });
  }
  if (!gl) { setText('capName', 'WebGL2 not available'); throw new Error('WebGL2 not available'); }

  const VS = `#version 300 es
in vec2 aP; void main(){ gl_Position = vec4(aP, 0.0, 1.0); }`;

  const SCENE_FS = `#version 300 es
precision highp float;
uniform sampler2D uBg0, uBg1, uTank;
uniform vec2 uRes, uCam;
uniform float uZoom, uBgMix, uBgZoom0, uBgZoom1, uDark, uRays, uTime, uTankLight;
uniform vec4 uTankP;      // x, y, sprite rotation (heading + sprite aim), opacity
uniform float uTankS, uTankTint, uRS;
uniform vec4 uTankBake;   // the ground colour baked into the sprite's bubbles, and how much of it to swap
out vec4 o;
uniform vec2 uBgRef;
// the floor is far below: it moves slowly (parallax) and is shown a little magnified so the image never runs out
vec3 bgAt(sampler2D t, vec2 frag, float z, float bias){
  vec2 c = (uCam - uBgRef) * 0.12 + (frag - 0.5 * uRes) * (2.0 / (z * 1.3 * uRS)) + vec2(825.0, 675.0);
  return texture(t, c / vec2(1650.0, 1350.0), bias).rgb;
}
vec2 spriteUV(vec2 d, float th){ float c = cos(th), s = sin(th); return vec2(0.5) + vec2(c * d.x + s * d.y, -s * d.x + c * d.y) / uTankS; }
void main(){
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float pxW = 2.0 / (uZoom * uRS);
  vec2 p = uCam + (frag - 0.5 * uRes) * pxW;
  float zf = pow(uZoom, 0.25);
  float bias = 1.0 + 2.0 * (1.0 - uZoom);
  vec3 c = mix(bgAt(uBg0, frag, uBgZoom0 * zf, bias), bgAt(uBg1, frag, uBgZoom1 * zf, bias), uBgMix);
  if (uRays > 0.0) {
    vec2 d = normalize(vec2(0.42, 1.0));
    float x = dot(p, vec2(d.y, -d.x)) * 0.6 + dot(p, d) * 0.05;
    float r = pow(0.5 + 0.5 * sin(x * 0.0042 + 0.8 * sin(x * 0.0011 + uTime * 0.25)), 7.0)
            + 0.6 * pow(0.5 + 0.5 * sin(x * 0.0071 + 1.7 + uTime * 0.18), 9.0);
    c += vec3(0.30, 0.50, 0.55) * r * uRays * 0.30;
  }
  c *= uDark;
  if (uTankP.w > 0.0) {
    float th = uTankP.z;
    vec2 su = spriteUV(p - uTankP.xy - vec2(12.0, 20.0), th);
    float sa = textureLod(uTank, su, 4.5).a;
    c *= 1.0 - 0.28 * sa * uTankP.w;
    vec2 tu = spriteUV(p - uTankP.xy, th);
    if (tu.x > 0.0 && tu.x < 1.0 && tu.y > 0.0 && tu.y < 1.0) {
      vec4 s = texture(uTank, tu);
      vec3 sr = s.rgb / max(s.a, 1e-3);   // texture is premultiplied for clean filtering
      // the sprite was rendered over a pale ground that shows through its bubbles: swap that baked ground
      // for the real scene where the sprite has the ground's colour, so the film reads clear, not milky
      vec3 dg = sr - uTankBake.rgb;
      float tr = uTankBake.w * exp(-dot(dg, dg) / 0.02);
      vec3 sc = (sr * uTankLight + (c - uTankBake.rgb * uTankLight) * tr) * mix(vec3(1.0), vec3(0.80, 0.93, 1.13), uTankTint);
      c = mix(c, sc, s.a * uTankP.w);
    }
  }
  o = vec4(c, 1.0);
}`;

  const FILM_FS = `#version 300 es
precision highp float;
#define NB ${NB}
#define NP ${NP}
uniform sampler2D uScene;
uniform vec2 uRes, uCam;
uniform float uZoom, uTime;
uniform vec4 uBlob[NB];    // x, y, r, on
uniform vec4 uBlobB[NB];   // opacity, player tint, ripple wavenumber, thickness scale
uniform vec4 uModes[NB*2]; // shape modes n=2..5 (cos, sin), fraction of r
uniform vec4 uBump[NB];    // angle, width (rad), amplitude (px), local dome radius
uniform vec4 uRip[NB];     // angle, age (s), amplitude (px), speed (rad/s)
uniform vec4 uLink[2];     // pair (0,1) and (1,2): smooth k, wall amount, wall hole 0..1
uniform vec4 uHole;        // x, y, radius, rim width
uniform vec2 uHoleDir;
uniform vec4 uDrain;       // x, y, spread, target thickness nm
uniform float uDrainAmt;
uniform vec4 uThin[2];     // x, y, spread, factor
uniform vec4 uRing[2];     // x, y, radius, amplitude nm
// tiny bubbles live in a NP x 2 float texture, not in uniforms, so the shader stays under WebGL2's minimum of
// 224 fragment uniform vectors (iPhone and low-end Android only promise that much).
// row 0: x, y, r, alpha; row 1: wobble (ellipse) amount, wobble axis angle, player tint, pop flash
uniform highp sampler2D uPartTex;
uniform int uNPart;
uniform vec4 uSpin;        // own bubble: centre x, y, band rotation angle, radius
uniform float uRS;
uniform vec3 uEnvSky, uEnvDeep;
uniform float uDeep;       // 0 shallow .. 1 dark water (1 - world light)
uniform vec4 uTankGlow;    // tank x, y, outer radius, glow amount
uniform float uNoRefr;     // 0..1: stop the film refracting the tank (no ghost copy through a wall)
uniform float uGrid;       // grid check: faint lines through the grid's columns and rows, a cross on every field centre
uniform float uGridX[6], uGridY[5];
out vec4 o;
const float PI = 3.14159265;
float angD(float a, float b){ float d = a - b; return atan(sin(d), cos(d)); }
float smin(float a, float b, float k){ if (k <= 0.0) return min(a, b); float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ return 0.55 * vnoise(p) + 0.30 * vnoise(p * 2.1 + 3.1) + 0.15 * vnoise(p * 4.3 + 7.7); }

float blobD(int i, vec2 p, out float rc){
  vec4 b = uBlob[i];
  if (b.w < 0.5) { rc = 1.0; return 1e5; }
  vec2 q = p - b.xy; float L = length(q); float th = atan(q.y, q.x);
  vec4 m0 = uModes[2*i], m1 = uModes[2*i+1];
  float dr = (m0.x*cos(2.0*th) + m0.y*sin(2.0*th) + m0.z*cos(3.0*th) + m0.w*sin(3.0*th)
            + m1.x*cos(4.0*th) + m1.y*sin(4.0*th) + m1.z*cos(5.0*th) + m1.w*sin(5.0*th)) * b.z;
  // local surface features (bump, ripple) fade out towards the inside, so they bend the film only near its edge
  vec4 bu = uBump[i]; float prof = 0.0;
  if (bu.z != 0.0) {
    float da = angD(th, bu.x) / bu.y; prof = exp(-da*da);
    float span = max(160.0, 1.6 * abs(bu.z));
    dr += bu.z * prof * smoothstep(b.z - span, b.z - 0.2 * span, L);
  }
  vec4 rp = uRip[i];
  if (rp.z != 0.0) {
    float k = uBlobB[i].z; float c = rp.w * rp.y;
    float d1 = angD(th, rp.x + c), d2 = angD(th, rp.x - c);
    float w = 2.6 / k * (1.0 + rp.y * 1.2);
    float span = min(b.z * 0.5, 260.0);
    dr += rp.z * exp(-rp.y * 1.4) * (cos(d1 * k) * exp(-d1*d1/(w*w)) + cos(d2 * k) * exp(-d2*d2/(w*w))) * smoothstep(b.z - span, b.z - 0.25 * span, L);
  }
  rc = mix(b.z, bu.w, clamp(abs(bu.z) / max(bu.w, 1.0), 0.0, 1.0) * prof);
  return L - (b.z + dr);
}
float field(vec2 p, out float rc, out float op, out float tint, out float thk){
  float d[NB]; float r[NB];
  for (int i = 0; i < NB; i++) d[i] = blobD(i, p, r[i]);
  float s = smin(d[0], d[1], uLink[0].x);
  s = smin(s, d[2], uLink[1].x);
  for (int i = 3; i < NB; i++) s = min(s, d[i]);
  float ws = 0.0; rc = 0.0; op = 0.0; tint = 0.0; thk = 0.0;
  for (int i = 0; i < NB; i++) {
    float w = exp(-min((d[i] - s) / 30.0, 30.0));
    ws += w; rc += w * r[i]; op += w * uBlobB[i].x; tint += w * uBlobB[i].y; thk += w * uBlobB[i].w;
  }
  rc /= ws; op /= ws; tint /= ws; thk /= ws;
  return s;
}
float fieldS(vec2 p){ float a, b, c, d; return field(p, a, b, c, d); }

vec3 interf(float t, float cosT){ vec3 x = 2.0 * PI * 1.33 * t * cosT / vec3(650.0, 532.0, 450.0); vec3 s = sin(x); return s * s; }
vec2 uvOff(vec2 worldOff, float pxW){ return vec2(worldOff.x, -worldOff.y) / (pxW * uRes); }

void wallAt(int L, int i, int j, vec2 p, float pxW, inout float band, inout vec2 perp, inout float plat){
  vec4 lk = uLink[L];
  if (lk.y <= 0.0) return;
  vec4 a = uBlob[i], b = uBlob[j];
  if (a.w < 0.5 || b.w < 0.5) return;
  vec2 dv = b.xy - a.xy; float D = length(dv); if (D < 1.0) return;
  vec2 dir = dv / D;
  float x0 = (D*D + a.z*a.z - b.z*b.z) / (2.0 * D);
  float hc2 = a.z*a.z - x0*x0; if (hc2 <= 1.0) return;
  float hc = sqrt(hc2);
  vec2 m = a.xy + dir * x0; vec2 pp = vec2(-dir.y, dir.x);
  float alongS = dot(p - m, pp) / hc, along = abs(alongS);
  float across = dot(p - m, dir);
  float wd = max(2.0 * pxW, 5.0);
  float bnd = exp(-across*across/(wd*wd)) * smoothstep(1.0, 0.94, along);
  // the wall pops first at alongS = lk.w and the hole runs out to both Plateau borders
  bnd *= smoothstep(lk.z - 0.04, lk.z + 0.04, abs(alongS - lk.w)) * lk.y * (0.75 + 0.25 * along);
  if (bnd > band) { band = bnd; perp = dir * sign(across); }
  float pl = exp(-pow((along - 0.97) / 0.05, 2.0)) * exp(-across*across/(wd*wd*2.5)) * lk.y * (1.0 - smoothstep(0.0, 0.25, lk.z));
  plat = max(plat, pl);
}

void main(){
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float pxW = 2.0 / (uZoom * uRS);
  vec2 p = uCam + (frag - 0.5 * uRes) * pxW;
  vec2 uv0 = gl_FragCoord.xy / uRes;

  float rc, op, tint, thk;
  float s = field(p, rc, op, tint, thk);
  float e = pxW;
  vec2 g = vec2(fieldS(p + vec2(e, 0.0)) - s, fieldS(p + vec2(0.0, e)) - s) / e;
  float gln = max(length(g), 0.15);
  vec2 n2 = g / gln; float sd = s / gln;

  float cov = smoothstep(0.8 * pxW, -0.8 * pxW, sd) * op;
  float u = clamp(-sd / rc, 0.0, 1.0);
  float nz = sqrt(max(1.0 - (1.0 - u) * (1.0 - u), 0.0));
  vec3 N = vec3(n2 * (1.0 - u), nz);

  // window in the film (J4)
  float keep = 1.0, rim = 0.0, rimS = 0.0; vec2 rimN = vec2(0.0);
  if (uHole.z > 0.5) {
    vec2 dq = p - uHole.xy;
    float ra = dot(dq, uHoleDir), ta = dot(dq, vec2(-uHoleDir.y, uHoleDir.x));
    float dh = length(vec2(ra / 0.75, ta));
    float ang = atan(ta, ra);
    float rw = uHole.w * (1.0 + 0.3 * sin(ang * 23.0 + uTime * 3.0));
    keep = smoothstep(uHole.z - pxW, uHole.z + pxW, dh);
    rimS = (dh - uHole.z - rw * 0.4) / rw;
    rim = exp(-rimS * rimS) * smoothstep(rw * 1.2, -rw * 0.3, sd);
    rimN = normalize(dq + 1e-4);
  }
  float c = cov * keep;

  // shared walls
  float band = 0.0, plat = 0.0; vec2 perp = vec2(0.0);
  wallAt(0, 0, 1, p, pxW, band, perp, plat);
  wallAt(1, 1, 2, p, pxW, band, perp, plat);

  // refraction of what is below, strongest near the edge, slight dispersion
  vec2 off = -n2 * pow(1.0 - nz, 1.5) * 30.0 * c + perp * band * 6.0 + rimN * rimS * rim * 9.0;
  float tankD = length(p - uTankGlow.xy);
  off *= 1.0 - uNoRefr * (1.0 - smoothstep(uTankGlow.z * 1.0, uTankGlow.z * 1.6, tankD));
  vec3 scene;
  scene.r = texture(uScene, uv0 + uvOff(off, pxW)).r;
  scene.g = texture(uScene, uv0 + uvOff(off * 1.025, pxW)).g;
  scene.b = texture(uScene, uv0 + uvOff(off * 1.05, pxW)).b;

  // inside a bubble the reef keeps its exposure and contrast (a few % clearer); open water a little darker
  float inside = smoothstep(4.0 * pxW, -40.0, sd) * op;
  scene = mix(scene * 0.95, scene, inside);

  // film thickness: flowing pale bands, thicker towards the Plateau rim, local thinning, drain, rings
  // bands run roughly along the edge (drainage towards the Plateau border) and are swirled by the flow
  // the own bubble's bands slowly spin with it
  vec2 pf = p;
  if (uSpin.w > 1.0) {
    vec2 dq = p - uSpin.xy; float cs = cos(uSpin.z), sn = sin(uSpin.z);
    pf = mix(p, uSpin.xy + vec2(cs * dq.x - sn * dq.y, sn * dq.x + cs * dq.y), smoothstep(uSpin.w * 1.6, uSpin.w * 1.1, length(dq)));
  }
  vec2 fp = pf / (240.0 + 0.12 * rc);
  float fl = fbm(fp + vec2(uTime * 0.03, -uTime * 0.02));
  fl = fbm(fp * 1.2 + vec2(fl * 1.6, -fl) + vec2(-uTime * 0.025, uTime * 0.03));
  float bandsU = -sd / (90.0 + 0.06 * rc) + fl * 3.2 + uTime * 0.07;
  float t = (430.0 + 330.0 * (0.5 + 0.5 * sin(bandsU * 2.4)) + 220.0 * (fl - 0.5)) * thk;
  t *= mix(1.0, 1.45, smoothstep(0.10, 0.0, u));
  for (int k = 0; k < 2; k++) if (uThin[k].z > 0.0) {
    vec2 dq = p - uThin[k].xy; float m = exp(-dot(dq, dq) / (uThin[k].z * uThin[k].z));
    t *= mix(1.0, uThin[k].w, m);
  }
  float drainM = 0.0;
  if (uDrainAmt > 0.0) {
    vec2 dq = p - uDrain.xy;
    float dd = length(dq) / uDrain.z + (fl - 0.5) * 0.7;
    drainM = smoothstep(1.15, 0.55, dd) * uDrainAmt;
    t = mix(t, uDrain.w * (0.85 + 0.3 * fl), drainM);
  }
  for (int k = 0; k < 2; k++) if (uRing[k].w != 0.0) {
    float dd = length(p - uRing[k].xy) - uRing[k].z;
    t += uRing[k].w * cos(dd * 0.032) * exp(-dd * dd / (150.0 * 150.0));
  }
  t = max(t, 0.0);

  float sinI2 = 1.0 - nz * nz;
  float cosT = sqrt(1.0 - sinI2 / 1.769);
  vec3 I = interf(t, cosT);
  float Ibar = dot(I, vec3(0.3333));
  // "Soap film" look: thin, soft and calm, the colours stay pale
  I = mix(vec3(Ibar), I, mix(0.34, 1.0, drainM));
  I = mix(I, vec3(0.5), 0.3 * (1.0 - drainM));
  I *= mix(vec3(1.0), vec3(0.74, 0.94, 1.20), tint);

  // environment: scattered daylight from above, reef floor below, soft windows
  vec3 Rr = vec3(2.0 * nz * N.x, 2.0 * nz * N.y, 2.0 * nz * nz - 1.0);
  vec3 env = mix(uEnvDeep, uEnvSky, smoothstep(-0.6, 0.9, Rr.z)) + uEnvSky * 0.45 * exp(-Rr.z * Rr.z * 6.0);
  if (Rr.z < 0.0) {
    vec2 o2 = n2 * (60.0 + 140.0 * (-Rr.z));
    vec3 flr = texture(uScene, uv0 + uvOff(o2, pxW)).rgb;
    // never mirror the tank into a neighbouring film (that read as a ghost copy through the wall)
    float tankHit = 1.0 - smoothstep(uTankGlow.z * 0.9, uTankGlow.z * 1.4, length(p + o2 - uTankGlow.xy));
    env = mix(env, flr * 1.3 + 0.03, clamp(-Rr.z, 0.0, 1.0) * 0.6 * (1.0 - uNoRefr * tankHit));
  }
  vec3 L1 = normalize(vec3(-0.5, -0.6, 0.62)), L2 = normalize(vec3(0.55, 0.45, 0.70));
  float sp = pow(max(dot(Rr, L1), 0.0), 28.0) * 0.32 + pow(max(dot(Rr, L1), 0.0), 8.0) * 0.08 + pow(max(dot(Rr, L2), 0.0), 90.0) * 0.14;
  sp *= smoothstep(330.0, 180.0, rc / pxW);

  float Fe = pow(1.0 - nz, 2.4);
  float F = 0.02 + 0.98 * Fe;
  vec3 envW = mix(env, vec3(dot(env, vec3(0.333))) * 1.1 + 0.03, 0.35 + 0.6 * drainM);
  // the film only adds light, mostly near its edge; the last pixels are softened so there is no hard white line
  // small bubbles (own bubble) get a thinner, clearer rim than the giant fields
  float gain = mix(0.55, 2.3, smoothstep(250.0, 900.0, rc));
  vec3 add = (envW * I * gain * F * (1.0 - 0.35 * Fe) + envW * I * 0.38 * drainM + vec3(sp) * Ibar * 2.0) * c;
  // dark water: a dim cold rim light and pale bands keep film, neck and own bubble readable
  add += uDeep * c * (vec3(0.26, 0.34, 0.56) * pow(1.0 - nz, 5.0) * 0.55
                    + vec3(0.16, 0.22, 0.38) * (0.4 + I) * F * 0.9
                    + vec3(0.05, 0.07, 0.12) * I * smoothstep(0.3, 0.0, u) * 0.4);
  vec3 base = scene * (1.0 - 0.22 * F * c);
  vec3 col = 1.0 - (1.0 - base) * exp(-add * 1.1);   // soft add: never clips, falls off smoothly

  // the player's film carries a faint cool-blue glaze
  col = mix(col, col * vec3(0.93, 0.98, 1.04) + vec3(0.0, 0.004, 0.012), 0.25 * tint * c);

  // soft scatter just outside the silhouette (not a line)
  float halo = exp(-max(sd, 0.0) / (5.0 * pxW + 4.0)) * step(0.0, sd) * op * keep;
  col += uEnvSky * halo * 0.04;
  // the tank's own faint glow (dark water only)
  col += vec3(0.22, 0.40, 0.75) * uTankGlow.w * exp(-pow(tankD / (uTankGlow.z * 1.3), 2.0));

  // shared wall: a film seen edge on, translucent, tinted by its own interference
  if (band > 0.001) {
    vec3 Iw = interf(300.0 + 300.0 * fl, 0.35);
    Iw = mix(vec3(dot(Iw, vec3(0.333))), Iw, 0.3) * mix(vec3(1.0), vec3(0.78, 0.95, 1.18), tint);
    vec3 wc = (uEnvSky * 1.0 + 0.05) * (0.6 + Iw * 0.9);
    col = mix(col, wc, band * 0.30);
    col += (uEnvSky + 0.08) * plat * 0.22;
  }

  // rolled rim of the window: a thick liquid tube, bright edges, a highlight, refracting
  if (rim > 0.001) {
    float tz = sqrt(max(1.0 - rimS * rimS, 0.0));
    vec3 rcol = scene * 0.7 + (uEnvSky * 1.3 + 0.08) * (0.3 + 0.8 * pow(1.0 - tz, 1.3)) + vec3(0.85, 0.92, 0.95) * exp(-pow((rimS + 0.3) / 0.3, 2.0)) * 0.5;
    col = mix(col, rcol, rim * 0.9);
  }

  // tiny bubbles in the same soap film: clear centre, thin pale rim with faint interference, a small window
  for (int i = 0; i < NP; i++) {
    if (i >= uNPart) break;
    vec4 pt = texelFetch(uPartTex, ivec2(i, 0), 0), p2 = texelFetch(uPartTex, ivec2(i, 1), 0);
    vec2 dq = p - pt.xy;
    if (dot(dq, dq) < pt.z * pt.z * 1.8) {
      float cw = cos(p2.y), sw = sin(p2.y);
      vec2 qe = vec2(cw * dq.x + sw * dq.y, -sw * dq.x + cw * dq.y);
      float dd = length(vec2(qe.x / (1.0 + p2.x), qe.y / (1.0 - p2.x))) / pt.z;
      if (dd < 1.15) {
        float edge = pxW / pt.z;
        float a = pt.w * smoothstep(1.0 + edge, 1.0 - edge, dd);
        float pn = sqrt(max(1.0 - dd * dd, 0.0));
        float pF = 0.04 + 0.96 * pow(1.0 - pn, 3.0);
        vec3 sr = texture(uScene, uv0 + uvOff(-dq * 0.15, pxW)).rgb;
        float tt = 380.0 + 200.0 * sin(dd * 5.0 + float(i) * 1.7 + uTime * 0.6);
        vec3 Ip = interf(tt, sqrt(1.0 - (1.0 - pn * pn) / 1.769));
        Ip = mix(vec3(dot(Ip, vec3(0.333))), Ip, 0.4) * mix(vec3(1.0), vec3(0.76, 0.95, 1.18), p2.z);
        vec3 pa = (uEnvSky * 1.1 + 0.04) * Ip * 2.6 * pF + uDeep * vec3(0.30, 0.40, 0.65) * pF * 0.7;
        vec3 pr = 1.0 - (1.0 - sr * (1.0 - 0.2 * pF)) * exp(-pa * 1.1);
        pr = mix(pr, pr * vec3(0.88, 0.97, 1.07) + vec3(0.0, 0.01, 0.03), 0.6 * p2.z);
        vec2 hq = dq / pt.z - vec2(-0.32, -0.38);
        pr += vec3(0.55) * exp(-dot(hq, hq) / 0.018) * Ip.g * 2.0;
        pr += (uEnvSky + 0.15) * p2.w * pF;
        col = mix(col, pr, a);
      }
    }
  }
  if (uGrid > 0.5) {
    float lw = 1.2 * pxW;
    for (int i = 0; i < 6; i++) col = mix(col, vec3(0.55, 0.85, 1.0), 0.35 * exp(-pow((p.x - uGridX[i]) / lw, 2.0)) * step(0.5, mod(p.y / (24.0 * pxW), 1.0)));
    for (int i = 0; i < 5; i++) col = mix(col, vec3(0.55, 0.85, 1.0), 0.35 * exp(-pow((p.y - uGridY[i]) / lw, 2.0)) * step(0.5, mod(p.x / (24.0 * pxW), 1.0)));
    // every field's real centre: an orange cross; it must sit on a line crossing
    for (int i = 0; i < NB; i++) {
      if (i == 1 || uBlob[i].w < 0.5) continue;
      vec2 q = abs(p - uBlob[i].xy); float arm = 30.0 * pxW, th = 1.6 * pxW;
      float x = max(step(q.x, arm) * step(q.y, th), step(q.y, arm) * step(q.x, th));
      col = mix(col, vec3(1.0, 0.62, 0.2), 0.9 * x);
    }
  }
  o = vec4(col, 1.0);
}`;

  function sh(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function prog(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aP'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS), loc = {};
    for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name.replace('[0]', ''); loc[nm] = gl.getUniformLocation(p, nm); }
    return { p, loc };
  }
  const P_SCENE = prog(SCENE_FS), P_FILM = prog(FILM_FS);
  // own vertex array, so a host sharing this context keeps its own state
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  // tiny bubbles: NP x 2 RGBA32F, read with texelFetch (no filtering needed)
  const partTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, partTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, NP, 2, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const partData = new Float32Array(NP * 8);

  const sceneTex = gl.createTexture(), fbo = gl.createFramebuffer();
  function allocScene() {
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0);
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('scene framebuffer incomplete (' + st + ') at ' + W + 'x' + H);
  }
  allocScene();

  function texFromImage(img, wrap, premult) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premult);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }
  function loadImg(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('cannot load ' + src)); i.src = src; });
  }
  const TEX = { bg: [], tank: null, tanks: {} };
  const srcs = HOST ? HOST.images.bg.concat([HOST.images.light, HOST.images.dark])
    : BG_FILES.map(f => BG_DIR + f).concat([TANK_SPRITES.light.src, TANK_SPRITES.dark.src]);
  const ready = Promise.all(srcs.map(loadImg))
    .then(imgs => {
      while (gl.getError()) { /* clear errors that are not ours */ }
      for (let i = 0; i < 5; i++) TEX.bg.push(texFromImage(imgs[i], gl.MIRRORED_REPEAT, false));
      TEX.tanks.light = texFromImage(imgs[5], gl.CLAMP_TO_EDGE, true);
      TEX.tanks.dark = texFromImage(imgs[6], gl.CLAMP_TO_EDGE, true);
      TEX.tank = TEX.tanks.light;
      const err = gl.getError();
      if (err) throw new Error('texture upload failed (GL error ' + err + ')');
    });

  /* ------------------------------------------------------------------ state + film physics */
  function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutBack = x => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };

  function mkBlob() {
    return { on: false, x: 0, y: 0, r: 100, op: 1, tint: 0, ripK: 30, thick: 1, per: 1.4, zeta: 0.06,
      m: new Float32Array(8), mv: new Float32Array(8),
      bump: { ang: 0, w: 0.1, a: 0, v: 0, target: 0, T: 0.25, zeta: 0.4, rc: 100 },
      rip: { ang: 0, age: 99, amp: 0, speed: 0.5 } };
  }
  let S;
  function resetState() {
    S = { step: 0, t: 0, b: [], links: [{ k: 0, wall: 0, hole: 0 }, { k: 0, wall: 0, hole: 0 }],
      hole: { x: 0, y: 0, h: 0, hv: 0, target: 0, T: 0.35, zeta: 0.45, w: 22, dx: 1, dy: 0 },
      drain: { x: 0, y: 0, spread: 160, nm: 150, amt: 0 },
      thin: [{ x: 0, y: 0, s: 0, f: 1 }, { x: 0, y: 0, s: 0, f: 1 }],
      rings: [], parts: [],
      tank: { x: 0, y: 0, h: 0, op: 1, vx: 0, vy: 0 },
      cam: { x: 0, y: 0, zoom: 1 },
      bg: { i0: 0, i1: 1, mix: 0, z0: 1, z1: 1, dark: 1, rays: 0 },
      flags: {}, rnd: rng(7), phase: '', ev: {}, spin: 0 };
    for (let i = 0; i < NB; i++) S.b.push(mkBlob());
  }
  function kickModes(b, ang, amt) {
    for (let j = 0; j < 4; j++) { const n = j + 2; b.mv[2 * j] += amt * Math.cos(n * ang) / (j + 1); b.mv[2 * j + 1] += amt * Math.sin(n * ang) / (j + 1); }
  }
  function ripple(b, ang, amp, speed) { b.rip.ang = ang; b.rip.age = 0; b.rip.amp = amp; b.rip.speed = speed; }
  function ring(x, y, amp, speed, decay) { S.rings.push({ x, y, rad: 0, amp, speed, decay }); if (S.rings.length > 2) S.rings.shift(); }
  /* tiny bubbles: opt = { tint, wob (ellipse wobble 0..0.25), wf (Hz), pop (bursts at end of life), drift [x,y] px/s, swayA, swayF } */
  function spawn(x, y, vx, vy, r, life, grow, opt) {
    if (S.parts.length >= NP) S.parts.shift();
    const o = opt || {};
    const q = { x, y, vx, vy, r, r0: r, life, age: 0, grow: grow || 0, a: 1, tint: o.tint || 0, wob: o.wob || 0.03, wf: o.wf || 4,
      wph: S.rnd() * 6.28, wang: S.rnd() * 3.14, pop: !!o.pop, flash: 0, drift: o.drift || [0, 0], swayA: o.swayA || 0, swayF: o.swayF || 1, swayPh: S.rnd() * 6.28,
      mergeInto: null, mergeAt: 0 };
    S.parts.push(q); return q;
  }
  function burst(x, y, n, spread, rmin, rmax, speed) {
    for (let i = 0; i < n; i++) { const a = S.rnd() * Math.PI * 2, sp = speed * (0.3 + 0.7 * S.rnd());
      spawn(x + Math.cos(a) * spread * S.rnd(), y + Math.sin(a) * spread * S.rnd(), Math.cos(a) * sp, Math.sin(a) * sp, lerp(rmin, rmax, S.rnd()), 1.0 + S.rnd() * 0.8, 0.15); }
  }
  function physics() {
    for (const b of S.b) {
      if (!b.on) continue;
      const w2 = 2 * Math.PI / b.per;
      for (let sub = 0; sub < 2; sub++) {
        const dt = DT / 2;
        for (let j = 0; j < 4; j++) {
          const n = j + 2, w = w2 * Math.sqrt(n * (n - 1) * (n + 2) / 8);
          for (let c = 0; c < 2; c++) { const k = 2 * j + c;
            b.mv[k] += (-w * w * b.m[k] - 2 * b.zeta * w * b.mv[k]) * dt; b.m[k] = clamp(b.m[k] + b.mv[k] * dt, -(b.mMax || 0.2), b.mMax || 0.2); }
        }
        const bu = b.bump, K = Math.pow(2 * Math.PI / bu.T, 2), C = 2 * bu.zeta * Math.sqrt(K);
        bu.v += (K * (bu.target - bu.a) - C * bu.v) * dt; bu.a += bu.v * dt;
      }
      b.rip.age += DT;
    }
    const h = S.hole, K = Math.pow(2 * Math.PI / h.T, 2), C = 2 * h.zeta * Math.sqrt(K);
    h.hv += (K * (h.target - h.h) - C * h.hv) * DT; h.h += h.hv * DT; if (h.h < 0) { h.h = 0; h.hv = Math.max(h.hv, 0); }
    for (const r of S.rings) { r.rad += r.speed * DT; r.amp *= Math.exp(-DT / r.decay); }
    for (let i = S.parts.length - 1; i >= 0; i--) {
      const q = S.parts[i]; q.age += DT;
      // rising tiny bubble: drifts with the water, sways, grows a little as it rises towards the light
      const sway = q.swayA * Math.cos(q.swayF * 6.283 * q.age + q.swayPh);
      q.x += (q.vx + q.drift[0] - Math.sin(q.wang) * sway) * DT; q.y += (q.vy + q.drift[1] + Math.cos(q.wang) * sway) * DT;
      q.vx *= 0.95; q.vy *= 0.95; q.r *= 1 + q.grow * DT;
      q.wob *= Math.exp(-DT * 1.2);
      q.flash *= Math.exp(-DT * 10);
      if (q.mergeInto && q.age > q.mergeAt) {
        const o = q.mergeInto;
        if (S.parts.indexOf(o) < 0) q.mergeInto = null;
        else {
          q.x += (o.x - q.x) * 0.25; q.y += (o.y - q.y) * 0.25;
          if (Math.hypot(o.x - q.x, o.y - q.y) < (o.r + q.r) * 0.55) {
            o.r = Math.cbrt(o.r * o.r * o.r + q.r * q.r * q.r); o.wob = Math.min(0.25, o.wob + 0.18); o.wang = Math.atan2(q.y - o.y, q.x - o.x);
            S.parts.splice(i, 1); continue;
          }
        }
      }
      const popT = q.life - 0.1;
      if (q.pop && q.age > popT) {           // bursts: the film flashes, collapses, leaves nothing
        if (!q.popped) { q.popped = true; q.flash = 1; }
        q.a = 1 - (q.age - popT) / 0.1; q.r *= 0.86;
      } else q.a = sstep(0, 0.12, q.age) * (q.pop ? 1 : 1 - sstep(q.life * 0.6, q.life, q.age));
      if (q.age > q.life) S.parts.splice(i, 1);
    }
  }
  /* tank path: cubic Hermite through keys [t, x, y] */
  function pathAt(keys, t) {
    if (t <= keys[0][0]) return [keys[0][1], keys[0][2], 0, 0];
    const n = keys.length; if (t >= keys[n - 1][0]) return [keys[n - 1][1], keys[n - 1][2], 0, 0];
    let i = 0; while (keys[i + 1][0] < t) i++;
    const k0 = keys[i], k1 = keys[i + 1], dtk = k1[0] - k0[0], s = (t - k0[0]) / dtk;
    const tan = (j, c) => { if (j === 0 || j === n - 1) return 0; return (keys[j + 1][c] - keys[j - 1][c]) / (keys[j + 1][0] - keys[j - 1][0]); };
    const h00 = 2 * s * s * s - 3 * s * s + 1, h10 = s * s * s - 2 * s * s + s, h01 = -2 * s * s * s + 3 * s * s, h11 = s * s * s - s * s;
    const d00 = 6 * s * s - 6 * s, d10 = 3 * s * s - 4 * s + 1, d01 = -6 * s * s + 6 * s, d11 = 3 * s * s - 2 * s;
    const out = [0, 0, 0, 0];
    for (let c = 1; c <= 2; c++) {
      const m0 = tan(i, c) * dtk, m1 = tan(i + 1, c) * dtk;
      out[c - 1] = h00 * k0[c] + h10 * m0 + h01 * k1[c] + h11 * m1;
      out[c + 1] = (d00 * k0[c] + d10 * m0 + d01 * k1[c] + d11 * m1) / dtk;
    }
    return out;
  }
  function setTank(x, y, vx, vy) {
    const T = S.tank; T.vx = vx; T.vy = vy; T.x = x; T.y = y;
    if (cur === 1) return;   // J1: as in the game the transit never turns the tank; its heading stays fixed
    if (Math.hypot(vx, vy) > 40) {
      const want = Math.atan2(vy, vx);
      let d = want - T.h; d = Math.atan2(Math.sin(d), Math.cos(d)); T.h += d * 0.12;
    }
  }
  function follow(tx, ty) { S.cam.x += (tx - S.cam.x) * 0.09; S.cam.y += (ty - S.cam.y) * 0.09; }
  function giant(b, x, y) { b.on = true; b.x = x; b.y = y; b.r = R; b.per = 1.5; b.zeta = 0.05; b.ripK = 30; b.thick = 1; b.tint = 0; b.op = 1; }
  function playerFilm(b, r) { b.on = true; b.r = r; b.tint = 1; b.thick = 0.6; b.per = 0.55; b.zeta = 0.08; b.ripK = 8; b.op = 1; }
  function once(name) { if (S.flags[name]) return false; S.flags[name] = true; return true; }

  /* ------------------------------------------------------------------ the four journeys */
  const J = {};
  /* J1 variation: everything that may differ between runs comes from ONE seed (render-side only).
     With variation off every value sits at the middle of its range. Ranges are kept slight on purpose. */
  function makeVariation(seed, on) {
    const r = rng((seed | 0) * 9973 + 17);
    const f = (a, b) => { const x = r(); return on ? lerp(a, b, x) : (a + b) / 2; };
    const n = (a, b) => { const x = r(); return on ? Math.floor(lerp(a, b + 0.999, x)) : Math.round((a + b) / 2); };
    // wobble character: one dominant shape mode (2 = oval, 3 = triangle, 4 = square, 5 = star) over a weak rest
    const mix = () => { const dm = n(0, 3), w = [0.35, 0.3, 0.25, 0.2]; w[dm] = 1.7; return w; };
    const neck = f(0, 1);                  // 0 = short and thick .. 1 = long and thin
    const lively = f(0, 1);                // 0 = calm .. 1 = lively
    const PATTERNS = ['string', 'cluster', 'spray', 'big + satellites'];
    // Nothing here moves the tank: its path is the game's automatic slide. Values marked "unused" are still
    // drawn so that every seed keeps its other values.
    return {
      seed, on,
      // leaving
      exitY: f(-120, 120), exitAng: f(-0.21, 0.21), lean: f(-1, 1), pushT: f(-0.12, 0.12),   // exitY, exitAng, pushT unused; lean = neck shape only
      // the smooth union breaks when the gap reaches k/2, so k sets how long the neck gets before it snaps
      neck, k: lerp(130, 420, neck), pinchAt: 0.5, neckThin: lerp(0.15, 0.55, neck),
      lively, aKick: lerp(0.025, 0.105, lively), aMix: mix(), aZeta: lerp(0.075, 0.025, lively), aRip: lerp(14, 58, lively), aRipSp: f(0.35, 0.6),
      // tiny bubbles on leaving
      nTiny: n(3, 25), pattern: PATTERNS[n(0, 3)], rMin: f(3, 6), rMax: f(8, 22), pPop: f(0, 0.4), pMerge: f(0, 0.4),
      rise: f(0.06, 0.22), sway: f(3, 16), tinyDrift: [f(-30, 30), f(-30, 30)],
      nChain: n(3, 7),
      // travel (drift unused)
      drift: f(-130, 130), tWob: lerp(0.04, 0.24, lively), spin: f(-0.5, 0.5),
      // entering (entryAng, hold unused); dent = how far the walls press in before the shared wall pops
      entryAng: f(-0.26, 0.26), hold: f(0.45, 1.0), popAt: [-0.62, 0, 0.62][n(0, 2)] + f(-0.1, 0.1), dent: f(40, 120),
      bKick: lerp(0.06, 0.16, f(0, 1)), bMix: mix(), bZeta: f(0.025, 0.07), bRip: f(22, 60), leftN: n(0, 12),
      seedTiny: n(1, 1e6)
    };
  }
  function kickMix(b, ang, amt, mix) {
    for (let j = 0; j < 4; j++) { const n = j + 2, a = amt * mix[j] / (j + 1); b.mv[2 * j] += a * Math.cos(n * ang); b.mv[2 * j + 1] += a * Math.sin(n * ang); }
  }
  /* ---- the game's field grid and transit (src/game/simulation/world.ts, core/field-radius.ts) ----
     Fields sit on an integer col,row grid. Growth = min(3, 1 + floor(hypot(col,row))/60).
     Neighbour centres: spacing = 1391.9*sNext + trunc(1391.9*(sCur - sNext)/2) - 4 game px (world.ts:2016-2021).
     The exit is 4-way only (nearestExit, world.ts:2229): |x| >= |y| goes left/right, else up/down; no diagonals.
     Transit: control locks when the tank's centre passes the wall (world.ts:980); the tank slides straight to
     317*sNext px inside the new field's centre, on the line between the centres (world.ts:2022-2038);
     its heading does not change; control returns on arrival (world.ts:2079). The game slides 9% of the rest per
     frame; here the same line is eased in and out over the journey length instead. World px = 3 x game px. */
  const GP = 3;                                   // world px per game px
  const growthAt = (c, r) => Math.min(3, 1 + Math.floor(Math.hypot(c, r)) / 60);
  const fieldR = s => GP * 423.75 * s;
  const spacingOf = (sCur, sNext) => GP * (1391.9 * sNext + Math.trunc(1391.9 * (sCur - sNext) / 2) - 4);
  // world centre of grid cell (c, r), walking from the journey's start cell along x, then along y
  function cellPos(c0, r0, c, r) {
    let x = 0, y = 0, cc = c0, rr = r0;
    while (cc !== c) { const n = cc + Math.sign(c - cc); x += Math.sign(c - cc) * spacingOf(growthAt(cc, rr), growthAt(n, rr)); cc = n; }
    while (rr !== r) { const n = rr + Math.sign(r - rr); y += Math.sign(r - rr) * spacingOf(growthAt(cc, rr), growthAt(cc, n)); rr = n; }
    return [x, y];
  }
  const smoother = u => { u = clamp(u, 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };
  /* Time plan by distance: ONE smooth automatic line from a little inside the old field to the arrival point.
     Events (pinch, touch, pop) happen where the film physics puts them along that line; the slow start and end
     of the ease keep pinch and join readable while travel takes the fast middle. Every seed gets the same path. */
  function planJ1(d, V, dirName) {
    const s = tankScaleAt(d), D = journeySeconds(d);
    const dir = dirName === 'up' ? [0, -1] : [1, 0];
    const c0 = Math.round(d), r0 = 0, c1 = c0 + (dirName === 'up' ? 0 : 1), r1 = dirName === 'up' ? -1 : 0;
    const sA = growthAt(c0, r0), sB = growthAt(c1, r1);
    const Ra = fieldR(sA), Rb = fieldR(sB), spacing = spacingOf(sA, sB);
    const xEnd = spacing - GP * 317 * sB;          // arrival: 317*s game px from the new centre, towards the old one
    const x0 = Ra - 430 * s;                         // the clip starts a little inside the old field, already heading out
    const L = xEnd - x0;
    const along = t => x0 + L * smoother(t / D);
    const timeAt = x => { let lo = 0, hi = D; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (along(m) < x) lo = m; else hi = m; } return (lo + hi) / 2; };
    const tLock = timeAt(Ra);
    return { d, s, D, dir, dirName, c0, r0, c1, r1, sA, sB, Ra, Rb, spacing, x0, xEnd, L, along, timeAt, tLock,
      t6: D, dur: D + 0.8, Rf: Ra };
  }
  function bgDepth(d) { return (1 - worldLight(d)) * 4; }
  J[1] = {
    name: 'J1 Pinch off', dur: 7.8, bg: 0, bgRef: [R0 + GAP / 2, 0],
    phases: [[0, 'approach']],
    stills: { push: 1.75, leave: 2.42, 'just out': 2.9, travel: 3.7, touch: 5.05, joined: 6.0 },
    phase(t) {
      const e = S.ev, P = S.plan;
      if (t >= P.t6) return 'joined: control returns';
      if (e.merge != null) return 'joined';
      if (e.pop != null) return 'wall pops';
      if (e.touch != null) return 'touch: shared wall';
      if (e.pinch != null) return t > e.pinch + 0.45 ? 'travel' : 'just out, in its own bubble';
      if (S.flags.necking) return 'leave: neck pinches off';
      return t > P.tLock ? 'push: control locked, film wraps the tank' : 'approach';
    },
    setup() {
      const V = S.V, P = S.plan = planJ1(S.dist, V, RUN.dir), s = P.s;
      this.dur = P.dur; S.cam.zoom = RUN.zoom || 1 / Math.sqrt(s);
      R = P.Ra;
      // the real tank size sets the sprite scale; the own bubble always holds the whole tank with a margin
      const spr = spriteFor(P.d);
      S.tankR = tankUnitsAt(P.d) * 3;                 // outer radius in world px (3 world px per tank unit)
      S.tankScale = tankUnitsAt(P.d) / spr.units;
      const RT = S.tankR * 1.18 + 26 * Math.sqrt(s); S.RT = RT;
      // the shared wall may press in only as far as the margin allows: the tank never pokes through it
      S.dent = (RT - S.tankR - 8 * s) / 0.95 * lerp(0.3, 1, (V.dent - 40) / 80);
      const dir = P.dir; S.dirV = dir;
      BX = P.spacing;
      giant(S.b[0], 0, 0); giant(S.b[2], dir[0] * P.spacing, dir[1] * P.spacing); S.b[2].r = P.Rb;
      playerFilm(S.b[1], RT); S.b[1].on = false; S.b[1].mMax = 0.1;
      S.b[0].zeta = V.aZeta; S.b[2].zeta = V.bZeta;
      // the other neighbours on the grid, dimmed: they only show when the camera is far enough out
      S.nbr = [];
      for (let dc = -2; dc <= 3; dc++) for (let dr = -2; dr <= 2; dr++) {
        const c = P.c0 + dc, r = P.r0 + dr;
        if ((c === P.c0 && r === P.r0) || (c === P.c1 && r === P.r1)) continue;
        const pos = cellPos(P.c0, P.r0, c, r); S.nbr.push({ c, r, x: pos[0], y: pos[1], R: fieldR(growthAt(c, r)) });
      }
      S.grid = { c0: P.c0, r0: P.r0 };
      // the path: one straight line along dir, eased in and out, heading fixed along it
      S.path = t => { const a = P.along(Math.min(t, P.D)), v = t < P.D ? (P.along(t + 1e-3) - P.along(t)) / 1e-3 : 0; return [dir[0] * a, dir[1] * a, dir[0] * v, dir[1] * v]; };
      S.tank.h = Math.atan2(dir[1], dir[0]);
      S.tinyRnd = rng(V.seedTiny);
      this.bgRef = [dir[0] * P.spacing / 2, dir[1] * P.spacing / 2];
      if (RUN.grid) S.bg.dark = 0.55;   // grid check: the reef steps back so the grid and the fields read
      const dep = bgDepth(P.d); S.bg.i0 = Math.min(4, Math.floor(dep)); S.bg.i1 = Math.min(4, S.bg.i0 + 1); S.bg.mix = dep - S.bg.i0;
    },
    step(t) {
      const V = S.V, A = S.b[0], T = S.b[1], B = S.b[2], tk = S.tank, ev = S.ev, rr = S.tinyRnd, P = S.plan, sc = P.s, sq = Math.sqrt(sc);
      const xa = tk.x * S.dirV[0] + tk.y * S.dirV[1];          // progress along the line, from the old centre
      T.on = T.r > 2 && xa > P.Ra - 2 * S.RT;
      T.x = tk.x; T.y = tk.y;
      const kN = V.k * sc;
      // once the neck breaks it is gone at once (the leaning bump can otherwise keep a thread alive)
      S.links[0].k = ev.pinch == null ? kN : kN * Math.max(0, 1 - (t - ev.pinch) / 0.04);
      const gap = Math.hypot(T.x - A.x, T.y - A.y) - T.r - A.r;
      const ang0 = Math.atan2(T.y - A.y, T.x - A.x);
      const stretch = clamp((xa - (P.Ra - 160 * sc)) / (360 * sc), 0, 1);
      const ex = [A.r * Math.cos(ang0), A.r * Math.sin(ang0)];
      S.thin[0] = { x: ex[0], y: ex[1], s: 320 * sc, f: ev.pinch != null ? lerp(S.thin[0].f, 1, 0.03) : 1 - V.neckThin * stretch };
      if (gap > 0.15 * kN) S.flags.necking = true;
      // the neck leans to one side (up to ~12 deg): the big film is pulled out more on that side of its base
      const bA = A.bump;
      if (ev.pinch == null) { bA.ang = ang0 + V.lean * 0.11 / Math.sqrt(sc); bA.w = 0.07 / Math.sqrt(sc); bA.rc = 300 * sc; bA.T = 0.3; bA.zeta = 0.5; bA.target = 70 * sc * Math.abs(V.lean) * stretch; }
      else { bA.T = 0.45; bA.zeta = 0.12; bA.target = 0; }
      if (gap > V.pinchAt * kN && ev.pinch == null) {
        ev.pinch = t;
        kickMix(A, ang0, V.aKick, V.aMix); ripple(A, ang0, V.aRip, V.aRipSp); kickMix(T, ang0 + Math.PI, 0.3 + 0.5 * V.lively, V.aMix);
        const d = [Math.cos(ang0), Math.sin(ang0)], pp = [-d[1], d[0]];
        const a0 = [A.x + A.r * d[0], A.y + A.r * d[1]];               // where the neck left the big film
        const P = [a0[0] + d[0] * gap / 2, a0[1] + d[1] * gap / 2];    // the neck's middle
        const tp = { tint: 0.5, drift: V.tinyDrift };
        const opt = (o) => Object.assign({ wob: 0.06 + 0.12 * rr(), wf: 3 + 4 * rr(), swayA: V.sway * (0.5 + rr()), swayF: 0.6 + 1.2 * rr() }, tp, o);
        // 1. the neck breaks into a short chain of droplets: big and small in turn (Rayleigh-Plateau).
        //    The end ones are pulled back into the films, the middle ones stay a moment, some merge or pop.
        const neckW = kN * (0.10 - 0.04 * V.neck);
        const chain = [];
        for (let i = 0; i < V.nChain; i++) {
          const fr = (i + 0.5) / V.nChain, main = (i % 2) === 0;
          const r0 = neckW * (main ? 0.55 + 0.25 * rr() : 0.22 + 0.12 * rr());
          const x = a0[0] + d[0] * gap * fr + pp[0] * (rr() - 0.5) * 3, y = a0[1] + d[1] * gap * fr + pp[1] * (rr() - 0.5) * 3;
          const end = fr < 0.22 ? -1 : fr > 0.78 ? 1 : 0;
          const vb = end * (40 + 30 * rr()) * sq;
          const q = spawn(x, y, d[0] * vb + tk.vx * 0.5 * (end > 0 ? 1 : 0), d[1] * vb + tk.vy * 0.5 * (end > 0 ? 1 : 0), r0,
            end !== 0 ? 0.25 + 0.2 * rr() : 1.4 + 1.4 * rr(), V.rise * 0.6, opt({ wob: 0.2, wf: 6 + 3 * rr(), pop: end === 0 && rr() < V.pPop }));
          chain.push(q);
        }
        for (let i = 1; i < chain.length; i++) if ((i % 2) === 1 && rr() < 0.35 + V.pMerge && !chain[i].pop) { chain[i].mergeInto = chain[i - 1]; chain[i].mergeAt = 0.15 + 0.4 * rr(); }
        // 2. the swarm of tiny bubbles: one of four patterns, further out there are more (the journey is short)
        const nTiny = Math.round(V.nTiny * (1 + 0.5 * S.plan.d / WORLD_LIGHT_FAR));   // (P here is the neck point, not the plan)
        const made = [];
        const rSz = () => sq * lerp(V.rMin, V.rMax, rr() * rr());
        for (let i = 0; i < nTiny; i++) {
          let x, y, vx, vy, r0, life = 1.8 + 1.6 * rr();
          if (V.pattern === 'string') {           // a line trailing back along the neck, big to small
            r0 = sq * lerp(V.rMax, V.rMin, i / Math.max(1, nTiny - 1)) * (0.8 + 0.4 * rr());
            const s = -14 * sq - i * (r0 * 2.3 + 5 * sq), w = Math.sin(i * 0.7 + V.lean * 3) * 10 * sq;
            x = P[0] + d[0] * s + pp[0] * w; y = P[1] + d[1] * s + pp[1] * w; vx = -d[0] * 12 * rr(); vy = -d[1] * 12 * rr();
          } else if (V.pattern === 'cluster') {   // a loose knot beside the break
            const g = () => (rr() + rr() + rr() - 1.5) * 30 * sq; r0 = rSz();
            x = P[0] + g() + pp[0] * 25 * sq; y = P[1] + g() + pp[1] * 25 * sq; const a = rr() * 6.283, sp = 10 + 25 * rr(); vx = Math.cos(a) * sp; vy = Math.sin(a) * sp;
          } else if (V.pattern === 'spray') {     // flung sideways from the snap, small and fast, many pop
            const side = rr() < 0.5 ? -1 : 1, a = (rr() - 0.5) * 0.9, sp = (70 + 110 * rr()) * sq;
            r0 = sq * lerp(V.rMin, V.rMax * 0.75, rr()); x = P[0] + (rr() - 0.5) * 20 * sq; y = P[1] + (rr() - 0.5) * 20 * sq;
            vx = (pp[0] * side * Math.cos(a) + d[0] * Math.sin(a)) * sp; vy = (pp[1] * side * Math.cos(a) + d[1] * Math.sin(a)) * sp;
            life = 0.9 + 1.4 * rr();
          } else {                                // one large bubble with satellites around it
            if (i === 0) { r0 = sq * V.rMax * 1.7; x = P[0] - d[0] * 20 * sq; y = P[1] - d[1] * 20 * sq; vx = -d[0] * 10; vy = -d[1] * 10; life = 3.2; }
            else { const a = rr() * 6.283, rad = sq * V.rMax * (2.2 + 1.8 * rr()); r0 = sq * lerp(V.rMin, V.rMin * 2, rr());
              x = P[0] - d[0] * 20 * sq + Math.cos(a) * rad; y = P[1] - d[1] * 20 * sq + Math.sin(a) * rad; vx = Math.cos(a) * 8; vy = Math.sin(a) * 8; }
          }
          const pop = (V.pattern === 'spray' ? 2 : 1) * rr() < V.pPop * 1.6 && !(V.pattern === 'big + satellites' && i === 0);
          made.push(spawn(x, y, vx, vy, r0, pop ? 0.5 + 0.9 * rr() : life, V.rise * (0.6 + 0.8 * rr()), opt({ pop })));
        }
        const big = V.pattern === 'big + satellites' ? made[0] : null;
        for (let i = 0; i < made.length; i++) if (made[i] !== big && !made[i].pop && rr() < V.pMerge + (big ? 0.25 : 0)) {
          let best = big;
          if (!best) { let bd = 1e9; for (let j = 0; j < made.length; j++) if (j !== i && !made[j].mergeInto && !made[j].pop) { const dd = Math.hypot(made[j].x - made[i].x, made[j].y - made[i].y); if (dd < bd) { bd = dd; best = made[j]; } } }
          if (best && best !== made[i]) { made[i].mergeInto = best; made[i].mergeAt = 0.3 + 1.0 * rr(); }
        }
      }
      // travel: own bubble wobbles a little and its colour bands spin slowly
      if (ev.pinch != null && ev.merge == null) { if ((S.step % 25) === 0) kickModes(T, rr() * 6.28, V.tWob); S.spin += V.spin * DT; }
      const touchGap = Math.hypot(T.x - B.x, T.y - B.y) - B.r - T.r;
      if (touchGap < 2 && ev.touch == null && ev.pinch != null) { ev.touch = t; kickModes(T, Math.atan2(B.y - T.y, B.x - T.x), 0.5); }
      if (ev.touch != null && ev.pop == null) S.links[1].wall = Math.min(1, S.links[1].wall + DT * 6);
      const holeEnd = 1.05 + Math.abs(V.popAt);
      S.links[1].w = V.popAt;
      // the shared wall pops once the two films have pressed together by this seed's dent depth
      if (ev.touch != null && (-touchGap >= S.dent || ev.pop != null) && ev.merge == null) {
        if (ev.pop == null) {
          ev.pop = t;
          // tiny bubbles left where the wall lets go: start at the first break, spread along the wall
          const D = Math.hypot(B.x - T.x, B.y - T.y), dir = [(B.x - T.x) / D, (B.y - T.y) / D], pp = [-dir[1], dir[0]];
          const x0 = (D * D + T.r * T.r - B.r * B.r) / (2 * D), hc = Math.sqrt(Math.max(1, T.r * T.r - x0 * x0));
          const m = [T.x + dir[0] * x0, T.y + dir[1] * x0];
          for (let i = 0; i < V.leftN; i++) {
            const al = clamp(V.popAt + (rr() - 0.5) * 1.2, -0.95, 0.95);
            spawn(m[0] + pp[0] * al * hc + dir[0] * (rr() - 0.5) * 12, m[1] + pp[1] * al * hc + dir[1] * (rr() - 0.5) * 12, (rr() - 0.5) * 40, (rr() - 0.5) * 40,
              lerp(4, 12, rr()) * sq, 2.0 + 1.6 * rr(), V.rise, { tint: 0.6, wob: 0.1, wf: 3 + 3 * rr(), pop: rr() < V.pPop, drift: V.tinyDrift, swayA: V.sway, swayF: 1 });
          }
        }
        S.links[1].hole = Math.min(holeEnd, S.links[1].hole + DT * holeEnd / 0.2);
        if (S.links[1].hole >= holeEnd) {
          ev.merge = t; const ca = Math.atan2(T.y - B.y, T.x - B.x);
          kickMix(B, ca, V.bKick, V.bMix); ripple(B, ca, V.bRip, 0.5);
        }
      }
      if (ev.merge != null) {
        const m = clamp((t - ev.merge) / 0.8, 0, 1);
        S.links[1].wall = 0; S.links[1].k = 320 * sc * Math.min(1, m * 3);
        T.r = S.RT * (1 - sstep(0, 1, m)); B.r = P.Rb + 6 * sc * m;
      }
      // the game moves the camera by the same step as the transit (world.ts onCameraMove): it stays on the tank
      if (RUN.camFix) { S.cam.x = S.dirV[0] * P.spacing / 2; S.cam.y = S.dirV[1] * P.spacing / 2; } else { S.cam.x = tk.x; S.cam.y = tk.y; }
      // neighbours: on only while the camera can see them
      const vw = 0.5 * W * 2 / (S.cam.zoom * RS) * 1.1, vh = 0.5 * H * 2 / (S.cam.zoom * RS) * 1.1;
      S.nbrOn = S.nbr.filter(f => Math.abs(f.x - S.cam.x) < vw + f.R && Math.abs(f.y - S.cam.y) < vh + f.R).slice(0, NB - 3);
      for (let k = 3; k < NB; k++) {
        const b = S.b[k], f = S.nbrOn[k - 3];
        if (!f) { b.on = false; continue; }
        b.on = true; b.x = f.x; b.y = f.y; b.r = f.R; b.op = 0.4; b.tint = 0; b.thick = 1;   // dimmed, still
      }
      // background: the depth of this distance, one field deeper on arrival
      const dep = lerp(bgDepth(P.d), bgDepth(P.d + 1), sstep(P.Ra, P.spacing - P.Rb, xa));
      S.bg.i0 = Math.min(4, Math.floor(dep)); S.bg.i1 = Math.min(4, S.bg.i0 + 1); S.bg.mix = dep - S.bg.i0;
    }
  };
  J[2] = {
    name: 'J2 Slip through', dur: 6.6, bg: 1, bgRef: [R + GAP / 2, 0],
    phases: [[0, 'approach'], [0.95, 'push: film slides over the tank'], [1.6, 'leave: snaps shut, bubble wobbles'], [1.95, 'just out'], [2.2, 'travel: dash'], [3.45, 'touch: dimple inwards'], [4.4, 'joined: film closes and rings']],
    stills: { push: 1.45, leave: 1.68, 'just out': 1.95, travel: 2.6, touch: 4.1, joined: 4.75 },
    keys: [[0, R - 450, 0], [0.9, R - 150, 0], [1.5, R + 10, 0], [1.72, R + 140, 0], [2.0, R + 320, 0], [3.2, BX - R - 230, 0], [3.7, BX - R - 95, 0], [4.3, BX - R + 25, 0], [4.55, BX - R + 170, 0], [5.4, BX - R + 400, 0], [6.6, BX - R + 450, 0]],
    setup() { giant(S.b[0], 0, 0); giant(S.b[2], BX, 0); playerFilm(S.b[1], TANKR + 16); S.b[1].on = false; S.b[1].thick = 0.4; },
    step(t) {
      const A = S.b[0], T = S.b[1], B = S.b[2], tk = S.tank;
      const bA = A.bump, bB = B.bump;
      bA.ang = 0; bA.w = TANKR * 1.5 / R; bA.rc = 115;
      if (!S.flags.relA) {
        bA.T = 0.2; bA.zeta = 0.6; bA.target = Math.max(0, tk.x + TANKR + 6 - R);
        S.thin[0] = { x: R + bA.a * 0.6, y: 0, s: 230, f: 1 - 0.55 * clamp(bA.a / 150, 0, 1) };
        if (tk.x > R + 40 && once('relA')) {
          bA.target = 0; bA.T = 0.42; bA.zeta = 0.16; kickModes(A, 0, 0.09); ripple(A, 0, 48, 0.42); ring(R, 0, 210, 560, 1.0);
          T.on = true; T.op = 0.9; S.flags.coat = t;
        }
      } else S.thin[0].f = lerp(S.thin[0].f, 1, 0.04);
      if (T.on) { T.x = tk.x; T.y = tk.y; const a = clamp((t - S.flags.coat) / 0.9, 0, 1); T.op = 0.9 * (1 - a);
        if (a >= 1) { T.on = false; burst(tk.x, tk.y, 5, TANKR, 3, 7, 40); } }
      const sp = Math.hypot(tk.vx, tk.vy);
      if (sp > 380 && S.flags.relA && !S.flags.relB) {
        for (let i = 0; i < 2; i++) spawn(tk.x - 65 + (S.rnd() - 0.5) * 30, tk.y + (S.rnd() - 0.5) * 80, -80 - 120 * S.rnd(), (S.rnd() - 0.5) * 70, 3 + 6 * S.rnd(), 0.9 + 0.6 * S.rnd(), 0.35);
      }
      bB.ang = Math.PI; bB.w = TANKR * 1.5 / R; bB.rc = 115;
      if (!S.flags.relB) {
        bB.T = 0.2; bB.zeta = 0.6; bB.target = -Math.max(0, tk.x + TANKR + 6 - (B.x - B.r));
        S.thin[1] = { x: B.x - B.r + bB.a * 0.6, y: 0, s: 230, f: 1 - 0.5 * clamp(-bB.a / 150, 0, 1) };
        if (tk.x > B.x - B.r + 70 && once('relB')) {
          bB.target = 0; bB.T = 0.42; bB.zeta = 0.16; kickModes(B, Math.PI, 0.09); ripple(B, Math.PI, 48, 0.42); ring(B.x - B.r, 0, 210, 560, 1.0);
          T.on = true; T.op = 0.9; S.flags.coat = t;
        }
      } else S.thin[1].f = lerp(S.thin[1].f, 1, 0.04);
      follow(tk.x, tk.y);
      S.bg.mix = sstep(2.0, 3.4, t);
    }
  };
  // J3 lays the next field on a diagonal, so the pull-back shows several giant bubbles
  const J3B = [3500, 1300], J3U = (() => { const l = Math.hypot(J3B[0], J3B[1]); return [J3B[0] / l, J3B[1] / l]; })();
  const RB = 300;
  J[3] = {
    name: 'J3 Budding', dur: 7.6, bg: 2, bgRef: [1750, 650],
    phases: [[0, 'approach'], [0.8, 'push: a bud grows'], [2.2, 'leave: the bud lets go'], [3.0, 'just out: camera pulls back'], [3.6, 'travel: drifting on a current'], [5.0, 'touch: shared wall'], [5.4, 'joined: two become one']],
    stills: { push: 1.6, leave: 2.75, 'just out': 3.3, travel: 4.3, touch: 5.3, joined: 6.05 },
    keys: null,
    setup() {
      giant(S.b[0], 0, 0); giant(S.b[2], J3B[0], J3B[1]); playerFilm(S.b[1], 1); S.b[1].on = false; S.b[1].per = 0.8; S.b[1].thick = 0.65;
      const deco = [[1900, -2350, 1050], [-500, 2900, 950], [5300, -1000, 900]];
      for (let i = 0; i < 3; i++) { const b = S.b[3 + i]; giant(b, deco[i][0], deco[i][1]); b.r = deco[i][2]; b.per = 1.7 + i * 0.3; kickModes(b, i * 2.1, 0.02); }
      const p0 = [J3U[0] * (R - 450), J3U[1] * (R - 450)]; S.tank.x = p0[0]; S.tank.y = p0[1]; S.tank.h = Math.atan2(J3U[1], J3U[0]);
    },
    step(t) {
      const A = S.b[0], T = S.b[1], B = S.b[2], tk = S.tank, u = J3U, ang = Math.atan2(u[1], u[0]);
      const at = d => [u[0] * d, u[1] * d];
      let bc = null;
      const grow = clamp((t - 0.8) / 1.3, 0, 1);
      let rb = RB * (grow > 0 ? easeOutBack(grow) : 0);
      if (t < 3.0) {
        const go = sstep(2.2, 3.0, t);
        bc = at(R + rb * (0.5 + 0.58 * go));
        S.links[0].wall = clamp(rb / 60, 0, 1); S.links[0].k = 0;
        if (rb * (0.5 + 0.58 * go) > rb * 0.999 && rb > 50 && once('sep')) {
          S.links[0].wall = 0; kickModes(A, ang, 0.04); ripple(A, ang, 30, 0.4); kickModes(T, ang + Math.PI, 0.6);
          burst(A.x + u[0] * R, A.y + u[1] * R, 3, 20, 5, 10, 50);
        }
        if (S.flags.sep) S.links[0].wall = 0;
      } else {
        rb = RB;
        const p0 = at(R + RB * 1.08), p1 = [B.x - u[0] * (R + RB * 0.98), B.y - u[1] * (R + RB * 0.98)];
        const s = sstep(3.0, 5.05, t) * 0.7 + clamp((t - 3.0) / 2.05, 0, 1) * 0.3;
        const side = Math.sin(s * Math.PI) * 380;
        bc = [lerp(p0[0], p1[0], s) - u[1] * side, lerp(p0[1], p1[1], s) + u[0] * side];
        if (t > 5.05) { const push = sstep(5.05, 5.35, t) * RB * 0.38; bc = [p1[0] + u[0] * push, p1[1] + u[1] * push]; }
        if ((S.step % 22) === 0 && t < 5.0) kickModes(T, S.rnd() * 6.28, 0.10);
        const touch = Math.hypot(bc[0] - B.x, bc[1] - B.y) - (B.r + rb);
        if (touch < 2 && !S.flags.wallpop) S.links[1].wall = Math.min(1, S.links[1].wall + DT * 6);
        if (t > 5.38 && !S.flags.merge) {
          S.links[1].hole = Math.min(1.05, S.links[1].hole + DT / 0.2);
          if (once('wallpop')) burst(bc[0] + u[0] * rb * 0.8, bc[1] + u[1] * rb * 0.8, 6, 120, 6, 14, 60);
          if (S.links[1].hole >= 1.05 && once('merge')) { S.flags.tm = t; kickModes(B, ang + Math.PI, 0.16); ripple(B, ang + Math.PI, 70, 0.5); }
        }
        if (S.flags.merge) {
          const m = clamp((t - S.flags.tm) / 0.85, 0, 1);
          S.links[1].wall = 0; S.links[1].k = 520 * Math.min(1, m * 3);
          rb = RB * (1 - sstep(0, 1, m)); B.r = lerp(R, Math.sqrt(R * R + RB * RB), m);
        }
      }
      T.on = rb > 3; T.r = Math.max(rb, 1); T.x = bc[0]; T.y = bc[1];
      // tank: drive into the bud, ride inside it, then glide into the new field
      let tx, ty;
      if (t < 0.8) { const s = sstep(0, 0.8, t); [tx, ty] = at(lerp(R - 450, R - 170, s)); }
      else if (t < 2.2) { const s = sstep(0.8, 2.2, t); const a0 = at(R - 170); tx = lerp(a0[0], bc[0], s); ty = lerp(a0[1], bc[1], s); }
      else if (!S.flags.merge || t < S.flags.tm + 0.3) { tx = bc[0]; ty = bc[1]; }
      else { const s = sstep(S.flags.tm + 0.3, S.flags.tm + 1.6, t); const e = [B.x - u[0] * (R - 380), B.y - u[1] * (R - 380)]; const st = S.flags.mstart || (S.flags.mstart = [tk.x, tk.y]); tx = lerp(st[0], e[0], s); ty = lerp(st[1], e[1], s); }
      const vx = (tx - tk.x) / DT, vy = (ty - tk.y) / DT; setTank(tx, ty, vx, vy);
      // camera: pull back to show the giant bubbles, then return to game framing
      const zo = sstep(2.4, 3.6, t) * (1 - sstep(5.6, 6.9, t));
      S.cam.zoom = lerp(1, 0.22, zo);
      const mid = [(A.x + B.x) / 2 + 200, (A.y + B.y) / 2 + 150];
      follow(lerp(tk.x, mid[0], zo), lerp(tk.y, mid[1], zo));
      S.bg.mix = sstep(3.4, 5.6, t);
    }
  };
  J[4] = {
    name: 'J4 Open window', dur: 7.4, bg: 3, bgRef: [R + GAP / 2, 0],
    phases: [[0, 'approach'], [0.6, 'push: film drains, gold, silver, black'], [1.85, 'leave: a window opens'], [2.6, 'just out: window closes'], [3.1, 'travel: down the light rays'], [4.5, 'touch: the next film drains'], [5.3, 'touch: a window opens'], [6.0, 'joined']],
    stills: { push: 1.12, leave: 2.2, 'just out': 2.75, travel: 3.9, touch: 5.2, joined: 6.3 },
    keys: [[0, R - 460, 0], [1.0, R - 150, 0], [1.9, R - 118, 0], [2.25, R - 50, 0], [2.7, R + 190, 0], [3.0, R + 330, 0], [4.4, BX - R - 210, 0], [4.9, BX - R - 128, 0], [5.45, BX - R - 100, 0], [5.85, BX - R + 70, 0], [6.3, BX - R + 260, 0], [7.4, BX - R + 400, 0]],
    setup() { giant(S.b[0], 0, 0); giant(S.b[2], BX, 0); },
    step(t) {
      const A = S.b[0], B = S.b[2], tk = S.tank, h = S.hole, d = S.drain;
      // gold -> silver -> black film; values allow for the grazing view near the edge (path ~ t * 0.7)
      const drainTo = (t0) => { const x = t - t0; return x < 0.45 ? 215 : x < 0.8 ? lerp(215, 135, (x - 0.45) / 0.35) : lerp(135, 12, clamp((x - 0.8) / 0.4, 0, 1)); };
      if (t < 3.2) {
        d.x = R; d.y = 0; h.x = R; h.y = 0; h.dx = 1; h.dy = 0;
        if (!S.flags.closeA) { d.amt = sstep(0.6, 1.0, t); d.nm = drainTo(0.6); d.spread = 150 + 40 * sstep(0.6, 1.8, t); }
        if (t > 1.85 && once('openA')) { h.target = 125; h.T = 0.35; h.zeta = 0.45; burst(R, -40, 2, 10, 4, 7, 50); burst(R, 40, 2, 10, 4, 7, 50); }
        if (tk.x > R + 150 && once('closeA')) { h.target = 0; h.T = 0.3; h.zeta = 0.5; S.flags.tcA = t; }
        if (S.flags.closeA && h.h < 2 && once('shutA')) { kickModes(A, 0, 0.06); ripple(A, 0, 18, 0.45); ring(R, 0, 140, 520, 1.0); burst(R + 10, 0, 4, 25, 3, 7, 70); }
        if (S.flags.shutA) { d.nm = lerp(d.nm, 650, 0.12); d.amt = Math.max(0, d.amt - DT / 1.0); }
      } else {
        if (once('resetB')) { d.amt = 0; h.h = 0; h.hv = 0; h.target = 0; }
        const ex = B.x - B.r; d.x = ex; d.y = 0; h.x = ex; h.y = 0; h.dx = -1; h.dy = 0;
        if (!S.flags.closeB) { d.amt = sstep(4.55, 4.8, t); d.nm = drainTo(4.55); d.spread = 150 + 30 * sstep(4.55, 5.3, t); }
        if (t > 5.35 && once('openB')) { h.target = 125; h.T = 0.35; h.zeta = 0.45; burst(ex, -40, 2, 10, 4, 7, 50); }
        if (tk.x > ex + 145 && once('closeB')) { h.target = 0; h.T = 0.3; h.zeta = 0.5; }
        if (S.flags.closeB && h.h < 2 && once('shutB')) { kickModes(B, Math.PI, 0.06); ripple(B, Math.PI, 18, 0.45); ring(ex, 0, 140, 520, 1.0); burst(ex - 10, 0, 4, 25, 3, 7, 70); }
        if (S.flags.shutB) { d.nm = lerp(d.nm, 650, 0.12); d.amt = Math.max(0, d.amt - DT / 1.0); }
      }
      // descending: the reef sinks away and darkens, light rays to follow
      const dsc = sstep(2.9, 4.8, t);
      S.bg.z0 = lerp(1, 0.74, dsc); S.bg.z1 = lerp(1.25, 1, dsc); S.bg.mix = sstep(3.3, 5.0, t);
      S.bg.dark = lerp(1.12, 0.95, dsc);
      S.bg.rays = 1.6 * sstep(2.6, 3.2, t) * (1 - 0.6 * sstep(4.4, 5.4, t));
      if (t > 3.0 && t < 4.5 && (S.step % 4) === 0) spawn(tk.x + (S.rnd() - 0.2) * 900, tk.y + (S.rnd() - 0.5) * 700, 0, -25, 2 + 3 * S.rnd(), 1.4, 0.1);
      follow(tk.x, tk.y);
    }
  };

  /* ------------------------------------------------------------------ run */
  let cur = 1;
  // run settings: the seed only feeds this render-side variation, never the game's simulation
  // dir: 'right' or 'up' (the game has no diagonal moves); zoom/cam=fix/grid=1 are for the grid check
  const RUN = { seed: +QS.get('seed') || 1, vary: QS.get('vary') !== '0', dist: +QS.get('d') || 0, label: QS.get('label') || '',
    dir: QS.get('dir') === 'up' ? 'up' : 'right', zoom: +QS.get('zoom') || 0, camFix: QS.get('cam') === 'fix', grid: QS.get('grid') === '1' };
  function load(j) {
    cur = j; R = R0; BX = 2 * R0 + GAP;
    resetState();
    S.V = makeVariation(RUN.seed, RUN.vary); S.dist = RUN.dist; S.ev = {}; S.spin = 0; S.tankScale = 1; S.keys = null; S.path = null; S.nbr = []; S.nbrOn = [];
    const jj = J[j];
    S.bg.i0 = jj.bg; S.bg.i1 = Math.min(4, jj.bg + 1);
    jj.setup();
    const keys = S.keys || jj.keys;
    if (S.path) { const p = S.path(0); S.tank.x = p[0]; S.tank.y = p[1]; }
    else if (keys) { const p = pathAt(keys, 0); S.tank.x = p[0]; S.tank.y = p[1]; S.tank.h = Math.atan2(keys[1][2] - keys[0][2], keys[1][1] - keys[0][1]); }
    if (RUN.camFix && j === 1) { S.cam.x = S.dirV[0] * S.plan.spacing / 2; S.cam.y = S.dirV[1] * S.plan.spacing / 2; } else
    S.cam.x = S.tank.x; S.cam.y = S.tank.y;
    const nm = RUN.label || (j === 1 ? `${jj.name} · ${RUN.dist} fields · ${S.plan.t6.toFixed(1)} s` + (RUN.vary ? ` · seed ${RUN.seed}` : ' · no variation') : jj.name);
    setText('capName', nm); S.name = nm;
    if (!HOST) for (const b of document.querySelectorAll('button[data-j]')) b.classList.toggle('on', +b.dataset.j === j);
  }
  function simStep() {
    const jj = J[cur]; const t = S.step * DT;
    const keys = S.keys || jj.keys;
    if (S.path) { const p = S.path(t); setTank(p[0], p[1], p[2], p[3]); }
    else if (keys) { const p = pathAt(keys, t); setTank(p[0], p[1], p[2], p[3]); }
    jj.step(t);
    physics();
    S.step++; S.t = S.step * DT;
    if (jj.phase) S.phase = jj.phase(S.t);
    else { let ph = ''; for (const q of jj.phases) if (S.t >= q[0]) ph = q[1]; S.phase = ph; }
  }

  const U = {
    blob: new Float32Array(NB * 4), blobB: new Float32Array(NB * 4), modes: new Float32Array(NB * 8), bump: new Float32Array(NB * 4), rip: new Float32Array(NB * 4),
    link: new Float32Array(8), thin: new Float32Array(8), ring: new Float32Array(8)
  };
  function draw() {
    if (!TEX.tank) return;
    const t = S.t, c = S.cam, bg = S.bg;
    gl.bindVertexArray(vao); gl.disable(gl.BLEND);
    // pass 1: background + tank into the scene texture
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, W, H);
    let p = P_SCENE; gl.useProgram(p.p); let L = p.loc;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, TEX.bg[bg.i0]); gl.uniform1i(L.uBg0, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, TEX.bg[bg.i1]); gl.uniform1i(L.uBg1, 1);
    const spr = cur === 1 ? spriteFor(S.dist) : TANK_SPRITES.light;
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, spr === TANK_SPRITES.dark ? TEX.tanks.dark : TEX.tanks.light); gl.uniform1i(L.uTank, 2);
    gl.uniform2f(L.uRes, W, H); gl.uniform2f(L.uCam, c.x, c.y); gl.uniform1f(L.uZoom, c.zoom);
    gl.uniform2f(L.uBgRef, J[cur].bgRef[0], J[cur].bgRef[1]);
    gl.uniform1f(L.uBgMix, bg.mix); gl.uniform1f(L.uBgZoom0, bg.z0); gl.uniform1f(L.uBgZoom1, bg.z1);
    gl.uniform1f(L.uDark, bg.dark); gl.uniform1f(L.uRays, bg.rays); gl.uniform1f(L.uTime, t);
    const depth = lerp(bg.i0, bg.i1, bg.mix);
    // each sprite was rendered for its own light: only a small correction for depths in between
    gl.uniform1f(L.uTankLight, spr === TANK_SPRITES.dark ? 1.0 + 0.04 * (4 - depth) : 1.0 - 0.22 * depth);
    gl.uniform4f(L.uTankP, S.tank.x, S.tank.y, S.tank.h + spr.aimDeg * Math.PI / 180, S.tank.op);
    gl.uniform1f(L.uTankS, SPR * (S.tankScale || 1)); gl.uniform1f(L.uTankTint, 0); gl.uniform1f(L.uRS, RS);
    gl.uniform4fv(L.uTankBake, spr.bake);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // pass 2: film over it
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    p = P_FILM; gl.useProgram(p.p); L = p.loc;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sceneTex); gl.uniform1i(L.uScene, 0);
    gl.uniform2f(L.uRes, W, H); gl.uniform2f(L.uCam, c.x, c.y); gl.uniform1f(L.uZoom, c.zoom); gl.uniform1f(L.uTime, t); gl.uniform1f(L.uRS, RS);
    const Tb = S.b[1]; gl.uniform4f(L.uSpin, Tb.x, Tb.y, S.spin || 0, cur === 1 && Tb.on ? Tb.r : 0);
    for (let i = 0; i < NB; i++) {
      const b = S.b[i];
      U.blob.set([b.x, b.y, b.r, b.on ? 1 : 0], i * 4);
      U.blobB.set([b.op, b.tint, b.ripK, b.thick], i * 4);
      U.modes.set(b.m, i * 8);
      U.bump.set([b.bump.ang, b.bump.w, b.bump.a, b.bump.rc], i * 4);
      U.rip.set([b.rip.ang, b.rip.age, b.rip.age < 4 ? b.rip.amp : 0, b.rip.speed], i * 4);
    }
    for (let i = 0; i < 2; i++) U.link.set([S.links[i].k, S.links[i].wall, S.links[i].hole, S.links[i].w || 0], i * 4);
    for (let i = 0; i < 2; i++) U.thin.set([S.thin[i].x, S.thin[i].y, S.thin[i].s, S.thin[i].f], i * 4);
    U.ring.fill(0); S.rings.forEach((r, i) => U.ring.set([r.x, r.y, r.rad, r.amp], i * 4));
    partData.fill(0);
    S.parts.forEach((q, i) => {
      partData.set([q.x, q.y, q.r, q.a], i * 4);
      partData.set([q.wob * Math.sin(6.283 * q.wf * q.age + q.wph), q.wang + 0.4 * q.age, q.tint, q.flash], (NP + i) * 4);
    });
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, partTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NP, 2, gl.RGBA, gl.FLOAT, partData); gl.uniform1i(L.uPartTex, 1);
    gl.uniform4fv(L.uBlob, U.blob); gl.uniform4fv(L.uBlobB, U.blobB); gl.uniform4fv(L.uModes, U.modes);
    gl.uniform4fv(L.uBump, U.bump); gl.uniform4fv(L.uRip, U.rip); gl.uniform4fv(L.uLink, U.link);
    gl.uniform4fv(L.uThin, U.thin); gl.uniform4fv(L.uRing, U.ring); gl.uniform1i(L.uNPart, S.parts.length);
    const h = S.hole; gl.uniform4f(L.uHole, h.x, h.y, h.h, h.w); gl.uniform2f(L.uHoleDir, h.dx, h.dy);
    const d = S.drain; gl.uniform4f(L.uDrain, d.x, d.y, d.spread, d.nm); gl.uniform1f(L.uDrainAmt, d.amt);
    const a0 = BG_AVG[bg.i0], a1 = BG_AVG[bg.i1], avg = [0, 1, 2].map(k => lerp(a0[k], a1[k], bg.mix) * bg.dark);
    // reflected light never drops to black: deep down the film still catches some cool scattered light
    const lift = 1 - Math.min(1, (avg[0] + avg[1] + avg[2]) / 1.2);   // more lift the darker the water
    gl.uniform3f(L.uEnvSky, Math.min(0.95, avg[0] + 0.2 + 0.14 * lift), Math.min(0.97, avg[1] + 0.25 + 0.18 * lift), Math.min(1.0, avg[2] + 0.33 + 0.26 * lift));
    gl.uniform3f(L.uEnvDeep, avg[0] * 0.7 + 0.02, avg[1] * 0.7 + 0.03, avg[2] * 0.7 + 0.04);
    const deep = clamp((depth - 1.2) / 2.3, 0, 1);
    gl.uniform1f(L.uDeep, deep);
    const tr = cur === 1 ? (S.tankR || 116) : 116;
    gl.uniform4f(L.uTankGlow, S.tank.x, S.tank.y, tr, 0.10 * deep * S.tank.op);
    gl.uniform1f(L.uNoRefr, cur === 1 && S.ev.pinch != null ? clamp((S.t - S.ev.pinch) / 0.3, 0, 1) : 0);
    gl.uniform1f(L.uGrid, cur === 1 && RUN.grid ? 1 : 0);
    if (cur === 1 && RUN.grid) {
      const g = S.grid, P = S.plan;
      gl.uniform1fv(L.uGridX, [-2, -1, 0, 1, 2, 3].map(dc => cellPos(g.c0, g.r0, g.c0 + dc, g.r0)[0]));
      gl.uniform1fv(L.uGridY, [-2, -1, 0, 1, 2].map(dr => cellPos(g.c0, g.r0, g.c0, g.r0 + dr)[1]));
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    setText('capPhase', S.phase);
    setText('clock', S.t.toFixed(2) + ' s');
  }

  /* realtime player + recording API */
  let playing = true, slow = false, acc = 0, last = 0;
  function loop(now) {
    if (playing) {
      const dt = Math.min(0.1, (now - (last || now)) / 1000) * (slow ? 0.25 : 1); acc += dt;
      while (acc >= DT) { acc -= DT; if (S.t < J[cur].dur + 1.0) simStep(); else { load(cur); } }
      draw();
    }
    last = now; requestAnimationFrame(loop);
  }
  const lab = {
    ready, J,
    load(j) { load(j); draw(); },
    /* hosted: step the journey by real seconds (50 sim steps/s) and draw; returns true while it still runs */
    advance(sec) {
      acc += Math.min(0.1, sec);
      while (acc >= DT) { acc -= DT; if (S.t < J[cur].dur) simStep(); }
      draw(); return S.t < J[cur].dur;
    },
    /* hosted: the host's canvas changed size */
    resize(w, h) { W = w; H = h; RS = (2 / 3) * Math.min(W / 550, H / 450); allocScene(); },
    name() { return S.name || ''; },
    pause(p) { playing = !p; },
    /* advance to video frame k at fps (sim steps at 50/s) and draw */
    frame(k, fps) { const target = Math.floor(k * SPS / (fps || 30) + 1e-6); while (S.step < target) simStep(); draw(); return S.t; },
    state() { return { t: S.t, phase: S.phase, tank: S.tank, cam: S.cam }; },
    set(o) { Object.assign(RUN, o); syncUI(); },
    events() { const pl = {}; for (const k in (S.plan || {})) if (typeof S.plan[k] !== 'function') pl[k] = S.plan[k]; return Object.assign({}, S.ev, { plan: pl, nParts: S.parts.length }); },
    planAt(d) { return planJ1(d, makeVariation(RUN.seed, RUN.vary), RUN.dir); },
    /* motion check: steps the whole journey and returns the largest per-step change of position,
       velocity and heading, and whether progress along the line ever goes backwards */
    track() {
      load(1); const P = S.plan, n = Math.ceil(P.dur * SPS); let prev = null, pv = null, maxDv = 0, maxDp = 0, maxDh = 0, back = 0, side = 0;
      for (let i = 0; i < n; i++) {
        simStep(); const T = S.tank, a = T.x * S.dirV[0] + T.y * S.dirV[1], sd = Math.abs(-T.x * S.dirV[1] + T.y * S.dirV[0]);
        side = Math.max(side, sd);
        if (prev) {
          const v = [T.x - prev.x, T.y - prev.y]; maxDp = Math.max(maxDp, Math.hypot(v[0], v[1]));
          if (a < prev.a - 1e-9) back++;
          if (pv) maxDv = Math.max(maxDv, Math.hypot(v[0] - pv[0], v[1] - pv[1]));
          maxDh = Math.max(maxDh, Math.abs(T.h - prev.h)); pv = v;
        }
        prev = { x: T.x, y: T.y, a, h: T.h };
      }
      return { steps: n, maxStepPx: maxDp / 3, maxSpeedJumpPxPerStep: maxDv / 3, maxHeadingJumpDeg: maxDh * 57.2958, backwardSteps: back, maxSidewaysPx: side / 3,
        tLock: P.tLock, D: P.D, spacingGamePx: P.spacing / 3, arrivalFromNewCentreGamePx: (P.spacing - P.xEnd) / 3 };
    },
    variation(seed) { return makeVariation(seed, true); },
    journeySeconds
  };
  if (HOST) {
    lab.set = o => Object.assign(RUN, o);
    return lab;
  }
  window.lab = lab;
  const $ = id => document.getElementById(id);
  function syncUI() {
    if (!$('seed')) return;
    $('seed').value = RUN.seed; $('vary').classList.toggle('on', RUN.vary); $('vary').textContent = 'Variation: ' + (RUN.vary ? 'on' : 'off');
    $('dist').value = RUN.dist; $('distOut').textContent = RUN.dist + ' fields · ' + journeySeconds(RUN.dist).toFixed(1) + ' s';
  }
  function restart() { load(cur); acc = 0; playing = true; }
  ready.then(() => {
    syncUI();
    load(+QS.get('j') || 1); draw();
    if (QS.get('rec') === '1') playing = false;
    requestAnimationFrame(loop);
  }).catch(e => { document.getElementById('capName').textContent = e.message; });
  for (const b of document.querySelectorAll('button[data-j]')) b.addEventListener('click', () => { cur = +b.dataset.j; restart(); });
  $('replay').addEventListener('click', restart);
  $('again').addEventListener('click', () => { RUN.seed = 1 + Math.floor(Math.random() * 99999); RUN.vary = true; syncUI(); cur = 1; restart(); });
  $('seed').addEventListener('change', e => { RUN.seed = (+e.target.value | 0) || 1; syncUI(); restart(); });
  $('vary').addEventListener('click', () => { RUN.vary = !RUN.vary; syncUI(); restart(); });
  $('dist').addEventListener('input', e => { RUN.dist = +e.target.value; syncUI(); });
  $('dist').addEventListener('change', restart);
  $('slow').addEventListener('click', e => { slow = !slow; e.target.classList.toggle('on', slow); });
  return lab;
}
if (!window.JOURNEY_HOSTED) createJourneyLab(null);
