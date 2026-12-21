// The GLSL of "Steel and glass" (decision 206): the 14 special kinds as polished steel and clear
// glass lit from the top left, with light beams. One instanced quad per object, numbers in a float
// texture (row = instance), three texels:
//   texel 0: centre x, centre y, unit (layer px per local unit), angle (radians)
//   texel 1: side (0 player, 1 enemy), object number, alpha, p1 (turret build, grow scale, whip tip)
//   texel 2: quad behind, ahead, across (all in units), beam reach (units)
// Object numbers: 0 mine, 1 seekerMine, 2 sapper, 3 grow, 4 push, 5 beam, 6 healBeam, 7 whip bead,
// 8 buster, 9 flak, 10 apocalypse, 11 singularity, 12 turret, 13 builder, 14 tether, 15 cable.
// Source text only, so a test can check it without Pixi. GLSL ES 3.00 (WebGL2). Light is premultiplied
// with the alpha under the rgb, like the film, so beams glow over the water.

export const SPECIAL_VERTEX = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uResolution;
uniform sampler2D uData;
out vec2 vL;
flat out float vPx;
flat out float vAngle;
flat out vec4 vB;
flat out vec4 vC;
void main() {
    int id = gl_InstanceID;
    vec4 a = texelFetch(uData, ivec2(0, id), 0);
    vec4 b = texelFetch(uData, ivec2(1, id), 0);
    vec4 c = texelFetch(uData, ivec2(2, id), 0);
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    float pxu = max(length(m[0].xy * uResolution * 0.5), 1e-3);
    float unit = max(a.z, 1e-3);
    float pad = 1.5 / (pxu * unit);
    int kind = int(b.y + 0.5);
    // The side-colour halo (decision 226) reaches about one unit beyond the body; the tether has none.
    float halo = kind == 14 ? 0.0 : 1.0;
    float hy = c.z + pad + halo;
    // The tether has a halo some pixels wide, whatever its unit. A beam grows only as much as its
    // bubble burst at the end of the reach needs (30 px round the end), not in its drawn length.
    float ahead = halo;
    if (kind == 14) hy = max(hy, 5.0 / (pxu * unit));
    if (kind == 5 || kind == 6) {
        hy = max(hy, 30.0 / (pxu * unit));
        ahead = max(halo, 30.0 / (pxu * unit));
    }
    float x0 = -c.x - pad - halo, x1 = c.y + pad + ahead;
    vec2 q = vec2(mix(x0, x1, aPosition.x * 0.5 + 0.5), aPosition.y * hy);
    float cs = cos(a.w), sn = sin(a.w);
    vec2 pos = a.xy + unit * vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y);
    gl_Position = vec4((m * vec3(pos, 1.0)).xy, 0.0, 1.0);
    vL = q;
    vPx = pxu * unit;
    vAngle = a.w;
    vB = b;
    vC = c;
}`;

export const SPECIAL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vL;
flat in float vPx;
flat in float vAngle;
flat in vec4 vB;
flat in vec4 vC;
out vec4 finalColor;
uniform vec4 uLook;
// The drawn frames so far, counted by the photoreal layer once per draw (render only): it animates
// the bubbles of the beam (decision 241), never the wall clock.
uniform float uFrame;

float gAa;
float gDim;
vec2 gLd;
vec3 gL3;
vec3 gTr;

float sq(float x) { return x * x; }
float cov(float sd) { return 1.0 - smoothstep(-gAa, gAa, sd); }
vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
vec4 pm(vec3 rgb, float a) { return vec4(rgb * a, a); }
vec3 sphereN(vec2 q) { return vec3(q, sqrt(max(1.0 - dot(q, q), 0.0))); }

// Polished steel: a dark cool base, a soft top-left light, a sharp glint, a pale bounce on the rim.
vec3 steel(vec3 n, vec3 base) {
    float lit = clamp(dot(n, gL3), 0.0, 1.0);
    vec3 h = normalize(gL3 + vec3(0.0, 0.0, 1.0));
    float spec = pow(clamp(dot(n, h), 0.0, 1.0), 48.0);
    float bounce = pow(clamp(dot(n.xy, -gLd), 0.0, 1.0), 2.0) * (1.0 - n.z);
    vec3 c = base * 1.2 * (0.3 + 0.95 * lit) + vec3(0.35, 0.5, 0.7) * bounce * 0.55;
    c += vec3(0.9, 0.95, 1.0) * spec * 0.85;
    return c * gDim;
}

// Clear glass: nearly see-through in the middle, bright at the rim, a glint and a far-side caustic.
vec4 glassBall(vec3 n, vec3 tint, float cvg, float body) {
    float rim = pow(1.0 - n.z, 2.0);
    float lit = clamp(dot(n, gL3), 0.0, 1.0);
    vec3 h = normalize(gL3 + vec3(0.0, 0.0, 1.0));
    float spec = pow(clamp(dot(n, h), 0.0, 1.0), 70.0);
    float far = pow(clamp(dot(n.xy, -gLd), 0.0, 1.0), 2.0) * (1.0 - n.z);
    float a = clamp(body + 0.55 * rim + 0.4 * far + 0.8 * spec, 0.0, 0.95);
    vec3 c = tint * (0.3 + 0.5 * lit + 0.9 * rim + 0.9 * far) + vec3(1.0) * spec;
    return pm(c * gDim, a * cvg);
}

// A glowing glass lens of radius r at d from the centre, bright in the middle, one glint.
vec4 lens(vec2 d, float r, vec3 col) {
    float rr = length(d);
    vec3 n = sphereN(d / r);
    float hot = exp(-sq(rr / (r * 0.65)));
    vec3 h = normalize(gL3 + vec3(0.0, 0.0, 1.0));
    // Far from the lens (a long beam's quad) n is not a unit vector: clamp the dot, or pow overflows
    // to inf, and inf times a zero coverage is NaN, which drew as a black line along the beam.
    float spec = pow(clamp(dot(n, h), 0.0, 1.0), 60.0);
    vec3 c = col * (0.45 + 1.0 * hot) + vec3(1.0) * spec * 0.9;
    return pm(c, cov(rr - r));
}

// Signed distance (about) to a triangle of any winding: negative inside.
float edgeD(vec2 p, vec2 a, vec2 b) {
    vec2 e = b - a;
    return (e.x * (p.y - a.y) - e.y * (p.x - a.x)) / length(e);
}
float sdTri(vec2 p, vec2 a, vec2 b, vec2 c) {
    float e1 = edgeD(p, a, b), e2 = edgeD(p, b, c), e3 = edgeD(p, c, a);
    return -max(min(e1, min(e2, e3)), min(-e1, min(-e2, -e3)));
}

vec4 socket(vec2 d, float r) { return pm(vec3(0.04, 0.05, 0.08) * gDim, cov(length(d) - r)); }

// Light: more rgb than alpha, so it adds over the water.
vec4 lightPm(vec3 rgb, float a) { return vec4(rgb * a, a * 0.6); }

vec4 kMine(vec2 p) {
    float rr = length(p);
    float a = atan(p.y, p.x);
    float sector = mod(a + 0.3927, 0.7854) - 0.3927;
    float along = rr * cos(sector), across = rr * sin(sector);
    float sdSp = max(abs(across) - 0.17 * clamp((1.0 - along) / 0.4, 0.0, 1.0), max(along - 1.0, 0.5 - along));
    vec2 dir = vec2(cos(a - sector), sin(a - sector));
    float facing = max(dot(dir, gLd), 0.0);
    vec3 spCol = (vec3(0.26, 0.30, 0.36) * (0.45 + 0.9 * facing) + vec3(0.8, 0.9, 1.0) * smoothstep(0.85, 1.0, along) * 0.5 * facing) * gDim;
    vec4 o = pm(spCol, cov(sdSp));
    o = over(pm(steel(sphereN(p / 0.66), vec3(0.30, 0.34, 0.40)), cov(rr - 0.66)), o);
    o = over(socket(p, 0.40), o);
    o = over(lens(p, 0.30, gTr * 1.25), o);
    return o;
}

vec4 kSeekerMine(vec2 p) {
    float rr = length(p);
    float a = atan(p.y, p.x);
    float sector = mod(a, 1.0472) - 0.5236;
    float along = rr * cos(sector), across = rr * sin(sector);
    float sdSp = max(abs(across) - 0.15 * clamp((0.96 - along) / 0.35, 0.0, 1.0), max(along - 0.96, 0.45 - along));
    vec2 dir = vec2(cos(a - sector), sin(a - sector));
    float facing = max(dot(dir, gLd), 0.0);
    vec3 spCol = (vec3(0.22, 0.30, 0.34) * (0.45 + 0.9 * facing) + vec3(0.8, 0.95, 1.0) * smoothstep(0.82, 0.96, along) * 0.5 * facing) * gDim;
    vec4 o = pm(spCol, cov(sdSp));
    o = over(pm(steel(sphereN(p / 0.62), vec3(0.26, 0.34, 0.38)), cov(rr - 0.62)), o);
    // The eye: a dark socket on the nose with a bright pupil in the side colour.
    vec2 e = p - vec2(0.38, 0.0);
    o = over(socket(e, 0.34), o);
    o = over(lens(e, 0.26, gTr * 1.5), o);
    // And a small fin on each side at the back.
    float finD = sdTri(vec2(p.x, abs(p.y)), vec2(-0.3, 0.42), vec2(-0.8, 0.85), vec2(-0.62, 0.36));
    o = over(pm(vec3(0.3, 0.4, 0.46) * gDim, cov(finD) * (1.0 - cov(rr - 0.62))), o);
    return o;
}

vec4 kSapper(vec2 p) {
    float rr = length(p);
    float a = atan(p.y, p.x);
    float sector = mod(a - 1.5708 + 1.0472, 2.0944) - 1.0472;
    float w = 0.15 * clamp(1.0 - abs(sector) / 0.62, 0.0, 1.0);
    float sdClaw = max(abs(rr - 0.86) - w, abs(sector) - 0.55);
    float facing = 0.5 + 0.5 * dot(p / max(rr, 1e-3), gLd);
    vec3 clawCol = (vec3(0.34, 0.38, 0.45) * (0.4 + 1.0 * facing) + vec3(0.85, 0.92, 1.0) * pow(facing, 6.0) * 0.4) * gDim;
    vec4 o = pm(clawCol, cov(sdClaw));
    o = over(pm(steel(sphereN(p / 0.68), vec3(0.28, 0.31, 0.37)), cov(rr - 0.68)), o);
    // A groove round the body and an amber lens in the middle.
    o = over(pm(vec3(0.03, 0.04, 0.06) * gDim, cov(abs(rr - 0.5) - 0.035) * cov(rr - 0.68)), o);
    o = over(socket(p, 0.40), o);
    o = over(lens(p, 0.31, vec3(1.0, 0.58, 0.14)), o);
    return o;
}

vec4 kGrow(vec2 p) {
    float rr = length(p);
    vec3 n = sphereN(p / 0.9);
    vec4 o = glassBall(n, vec3(0.45, 1.0, 0.6), cov(rr - 0.9), 0.1);
    // A second small reflection on the far side, and a faint inner bubble.
    float second = smoothstep(0.13, 0.0, length(p + gLd * 0.55) - 0.09) * 0.6;
    o = over(pm(vec3(1.0), second * cov(rr - 0.9)), o);
    float inner = (1.0 - smoothstep(0.0, 2.0 * gAa, abs(length(p - gLd * 0.12) - 0.42))) * 0.25;
    o = over(pm(vec3(0.7, 1.0, 0.8) * gDim, inner * cov(rr - 0.9)), o);
    return o;
}

vec4 kPush(vec2 p) {
    vec4 o = vec4(0.0);
    vec2 c0 = vec2(-0.3, 0.0);
    vec2 d = p - c0;
    float rd = length(d);
    float ang = abs(atan(d.y, d.x));
    float fade = smoothstep(1.1, 0.55, ang);
    float facing = 0.55 + 0.45 * dot(d / max(rd, 1e-3), gLd);
    vec3 ringCol = vec3(0.78, 0.95, 1.0) * (0.6 + 0.7 * facing);
    // Three shock arcs, thicker and stronger near the lens.
    o = over(pm(ringCol, cov(abs(rd - 1.12) - 0.075) * fade * 0.5), o);
    o = over(pm(ringCol, cov(abs(rd - 0.86) - 0.10) * fade * 0.75), o);
    o = over(pm(ringCol, cov(abs(rd - 0.60) - 0.12) * fade * 0.95), o);
    // The glass lens at the back of the wave.
    vec2 e = vec2((p.x + 0.38) / 0.42, p.y / 0.72);
    float re = length(e);
    vec3 n = sphereN(e / 1.0);
    vec4 lensGlass = glassBall(n, mix(vec3(0.7, 0.92, 1.0), gTr, 0.25), cov((re - 1.0) * 0.42), 0.22);
    o = over(lensGlass, o);
    return o;
}

// A hash of a number and of two numbers, 0 to 1, without sin (steady on every GPU).
float h11(float x) {
    x = fract(x * 0.1031);
    x *= x + 33.33;
    x *= x + x;
    return fract(x);
}
float h21(vec2 v) {
    vec3 q = fract(vec3(v.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

// One tiny bubble (decision 241), d pixels from its centre: a faint body in the colour, a light rim
// and a glint. Premultiplied. r is its radius in pixels (1 to 3 at phone scale).
vec4 bubbleDot(vec2 d, float r, vec3 col) {
    float rr = length(d);
    float body = 1.0 - smoothstep(r - 0.6, r + 0.6, rr);
    float rim = 1.0 - smoothstep(0.0, 0.9, abs(rr - r + 0.3));
    float glint = 1.0 - smoothstep(0.0, 0.3 * r + 0.4, length(d - vec2(-0.38, -0.38) * r));
    vec4 o = pm(col * 0.9, body * 0.4);
    o = over(pm(mix(col, vec3(1.0), 0.7), rim * 0.95), o);
    return over(pm(vec3(1.0), glint * body), o);
}

// The beam itself, dpx pixels from its axis: a darker saturated edge, a body of the colour, a
// brighter core, and a white-hot centre no wider than a pixel. The edge and body have real
// coverage, so the colour reads on bright sand as well as in the dark (light alone would not).
vec4 beamLight(float dpx, vec3 col) {
    vec4 o = pm(col * 0.5, (1.0 - smoothstep(2.6, 4.4, dpx)) * 0.6);
    o = over(pm(col, (1.0 - smoothstep(1.2, 2.8, dpx)) * 0.9), o);
    o = over(pm(mix(col, vec3(1.0), 0.4), (1.0 - smoothstep(0.4, 1.3, dpx)) * 0.95), o);
    return over(pm(vec3(1.0), exp(-sq(dpx / 0.5)) * 0.95), o);
}

// A tight stream of tiny bubbles along the beam, q in pixels (x along it from the emitter, y across).
// Two layers of hashed cells that drift outward and boil, one cell lookup each; uFrame counts the
// drawn frames. A bubble stays inside its cell along the beam, so one lookup finds it.
vec4 beamBubbles(vec2 q, vec3 col) {
    vec4 o = vec4(0.0);
    for (int layer = 0; layer < 2; layer++) {
        float cs = layer == 0 ? 9.0 : 6.0;
        float speed = layer == 0 ? 0.85 : 1.35;
        float seed = layer == 0 ? 1.0 : 53.0;
        float drift = uFrame * speed;
        float k = floor((q.x - drift) / cs);
        float h1 = h21(vec2(k, seed)), h2 = h21(vec2(k, seed + 7.0)), h3 = h21(vec2(k, seed + 19.0));
        if (h3 < 0.3) continue;
        float r = layer == 0 ? 1.0 + 2.0 * h1 * h1 : 0.9 + 0.9 * h1;
        float cx = k * cs + drift + r + h2 * (cs - 2.0 * r);
        float cy = (h1 - 0.5) * 7.0 + sin(uFrame * 0.09 + h2 * 6.2832) * 1.2;
        o = over(bubbleDot(q - vec2(cx, cy), r, col), o);
    }
    return o;
}

// The bubble burst where the beam ends, b pixels from the end: a soft flash in the colour and a
// cluster of up to 8 small bubbles that fly out and fade, over about 24 frames each, then start again.
vec4 beamBurst(vec2 b, vec3 col) {
    float rr = length(b);
    float pulse = 0.78 + 0.22 * sin(uFrame * 0.3);
    vec4 o = pm(col * 0.65, (1.0 - smoothstep(7.0, 26.0, rr)) * 0.5 * pulse);
    // A ring of the colour that spreads from the end and fades, once per cycle.
    float wave = fract(uFrame / 24.0);
    o = over(pm(col, (1.0 - smoothstep(0.0, 1.4, abs(rr - (6.0 + 18.0 * wave)))) * (1.0 - wave) * 0.85), o);
    o = over(pm(mix(col, vec3(1.0), 0.5), exp(-sq(rr / 9.0)) * 0.9 * pulse), o);
    for (int i = 0; i < 8; i++) {
        float fi = float(i);
        float t = uFrame / 24.0 + h11(fi * 1.3 + 9.1);
        float ph = fract(t);
        float ang = h11(fi * 3.1 + floor(t) * 7.7) * 6.2832;
        float dist = 4.0 + ph * 18.0;
        float r = (2.2 + 2.0 * h11(fi + 17.0)) * (1.0 - 0.35 * ph);
        vec4 bb = bubbleDot(b - dist * vec2(cos(ang), sin(ang)), r, col);
        o = over(bb * (1.0 - ph * ph * ph), o);
    }
    return o;
}

vec4 kBeam(vec2 p, bool heal) {
    // The side colour (gTr: blue player, pink enemy, green for the heal beam).
    vec3 hc = gTr;
    vec4 o = vec4(0.0);
    float reach = vC.w;
    vec2 q = p * vPx;
    if (p.x > 0.05) {
        float t = clamp(p.x / max(reach, 0.5), 0.0, 1.0);
        float inten = mix(1.0, 0.75, t) * smoothstep(0.05, 0.5, p.x) * (1.0 - smoothstep(reach - 0.4, reach + 0.5, p.x));
        vec4 stream = beamBubbles(q, hc) * smoothstep(3.0, 10.0, q.x) * (1.0 - smoothstep(reach * vPx - 8.0, reach * vPx - 1.0, q.x));
        o = over(stream, beamLight(abs(q.y), hc) * inten);
    }
    // The burst at the end of the reach (the quad is grown to hold it), where the beam stops.
    vec2 bq = q - vec2(reach * vPx, 0.0);
    if (reach > 0.05 && dot(bq, bq) < 900.0) o = over(beamBurst(bq, hc), o);
    // The emitter: a steel capsule, a glowing collar and a lens at the nose.
    float cx = clamp(p.x, -0.8, -0.4);
    float sd = length(vec2(p.x - cx, p.y)) - 0.6;
    float ny = clamp(p.y / 0.6, -1.0, 1.0);
    vec3 n = vec3(0.0, ny, sqrt(max(1.0 - ny * ny, 0.0)));
    vec3 st = steel(n, vec3(0.24, 0.27, 0.33));
    st *= 1.0 - 0.55 * (1.0 - smoothstep(0.03, 0.03 + 2.0 * gAa, abs(p.x + 0.98)));
    float collar = 1.0 - smoothstep(0.05, 0.05 + 2.0 * gAa, abs(p.x + 0.5));
    st = mix(st, hc * (0.7 + 0.6 * ny * -0.5), collar);
    o = over(pm(st, cov(sd)), o);
    o = over(lens(p - vec2(-0.04, 0.0), 0.34, hc), o);
    return o;
}

vec4 kBead(vec2 p) {
    float rr = length(p);
    vec4 o = vec4(0.0);
    bool tip = vB.w > 0.5;
    if (tip) o = lightPm(gTr, exp(-sq(rr / 0.6)) * 0.8);
    vec3 n = sphereN(p / 0.8);
    o = over(pm(steel(n, vec3(0.36, 0.40, 0.47)), cov(rr - 0.8)), o);
    if (tip) o = over(lens(p, 0.3, gTr * 1.3), o);
    return o;
}

vec4 kCable(vec2 p) {
    float ny = clamp(p.y / 0.8, -1.0, 1.0);
    vec3 n = vec3(0.0, ny, sqrt(max(1.0 - ny * ny, 0.0)));
    vec3 c = steel(n, vec3(0.32, 0.36, 0.43));
    // Strands: a slanted fine pattern along the cable.
    float strand = step(0.5, fract(p.x * 0.8 + p.y * 0.35));
    c *= 0.82 + 0.28 * strand;
    return pm(c, cov(abs(p.y) - 0.8) * step(-0.05, p.x));
}

vec4 kBuster(vec2 p) {
    float rr = length(p);
    float ringMask = cov(rr - 0.92) * (1.0 - cov(rr - 0.60));
    float t = clamp((rr - 0.76) / 0.16, -1.0, 1.0);
    vec2 dirv = p / max(rr, 1e-3);
    vec3 n = vec3(dirv * t * 0.9, sqrt(max(1.0 - t * t, 0.0)));
    vec4 o = vec4(0.0);
    // The glass pane inside the ring with two diagonal glints.
    float d = (p.x - p.y) * 0.7071;
    float glint = (1.0 - smoothstep(0.04, 0.11, abs(d + 0.15))) * 0.6 + (1.0 - smoothstep(0.03, 0.07, abs(d - 0.28))) * 0.3;
    vec3 pn = sphereN(p / 0.62);
    vec4 pane = glassBall(pn, vec3(0.55, 0.8, 1.0), cov(rr - 0.62), 0.28);
    pane = over(pm(vec3(1.0), glint * cov(rr - 0.60)), pane);
    o = over(pane, o);
    o = over(pm(steel(n, vec3(0.34, 0.38, 0.45)), ringMask), o);
    // A lamp on the nose in the side colour.
    vec2 e = p - vec2(0.84, 0.0);
    o = over(lightPm(gTr, exp(-sq(length(e) / 0.3)) * 0.7), o);
    o = over(lens(e, 0.11, gTr * 1.4), o);
    return o;
}

vec4 kFlak(vec2 p) {
    float rr = length(p);
    vec3 n = sphereN(p / 0.92);
    vec3 st = steel(n, vec3(0.32, 0.35, 0.41));
    // The seam: a dark cross round the ball.
    float groove = max(1.0 - smoothstep(0.03, 0.09, abs(n.x)), 1.0 - smoothstep(0.03, 0.09, abs(n.y)));
    st *= 1.0 - 0.6 * groove;
    vec4 o = pm(st, cov(rr - 0.92));
    // The fuse: a small steel cap with an orange light.
    vec2 e = p - vec2(0.5, -0.55);
    o = over(lightPm(vec3(1.0, 0.55, 0.15), exp(-sq(length(e) / 0.38)) * 0.65), o);
    o = over(socket(e, 0.2), o);
    o = over(lens(e, 0.14, vec3(1.0, 0.58, 0.16)), o);
    return o;
}

vec4 kApocalypse(vec2 p) {
    float rr = length(p);
    vec4 o = lightPm(vec3(1.0, 0.4, 0.1), exp(-sq((rr - 0.9) / 0.4)) * 0.6 * step(0.85, rr));
    vec3 n = sphereN(p / 0.9);
    vec3 st = steel(n, vec3(0.19, 0.20, 0.24));
    // A band round the middle and rivets of light on a ring round the window.
    st *= 1.0 - 0.45 * (1.0 - smoothstep(0.05, 0.1, abs(n.y + 0.55)));
    o = over(pm(st, cov(rr - 0.9)), o);
    o = over(socket(p, 0.46), o);
    o = over(lens(p, 0.38, vec3(1.0, 0.3, 0.08)), o);
    float a = atan(p.y, p.x);
    float sector = mod(a + 0.3927, 0.7854) - 0.3927;
    vec2 rivet = vec2(rr * cos(sector) - 0.66, rr * sin(sector));
    o = over(lens(rivet, 0.07, vec3(1.0, 0.7, 0.25)), o);
    return o;
}

vec4 kSingularity(vec2 p) {
    float rr = length(p);
    float cs = cos(0.35), sn = sin(0.35);
    vec2 pr = vec2(cs * p.x + sn * p.y, -sn * p.x + cs * p.y);
    float e = length(vec2(pr.x / 1.3, pr.y / 0.4));
    float ringD = abs(e - 1.0) * 0.46 - 0.075;
    float front = step(0.0, pr.y);
    vec3 violet = vec3(0.62, 0.34, 1.0);
    vec4 ringBack = vec4(0.0), ringFront = vec4(0.0);
    vec4 ringPm = vec4(mix(violet, vec3(0.92, 0.78, 1.0), exp(-sq(ringD / 0.03))) * cov(ringD), cov(ringD) * 0.9);
    ringBack = ringPm * (1.0 - front);
    ringFront = ringPm * front;
    vec4 o = ringBack;
    // The glass sphere with a dark core and a violet edge round it.
    float core = cov(rr - 0.36);
    vec4 sphereOver = glassBall(sphereN(p / 0.82), vec3(0.8, 0.84, 1.0), cov(rr - 0.82), 0.1);
    o = over(pm(vec3(0.045, 0.02, 0.09), core), over(pm(vec3(0.05, 0.04, 0.09) * gDim, cov(rr - 0.82) * 0.5), o));
    o = over(lightPm(violet, (1.0 - smoothstep(0.0, 0.08, abs(rr - 0.40))) * 0.8), o);
    o = over(sphereOver, o);
    o = over(ringFront, o);
    return o;
}

vec4 kTurret(vec2 p) {
    float rr = length(p);
    float build = clamp(vB.w, 0.0, 4.0);
    float len = 0.35 + 0.35 * build;
    // The barrel first, so the ball covers its root.
    float bx = clamp(p.x, 0.3, 0.3 + len);
    float sdBarrel = length(vec2(p.x - bx, p.y)) - 0.2;
    float by = clamp(p.y / 0.2, -1.0, 1.0);
    vec3 bn = vec3(0.0, by, sqrt(max(1.0 - by * by, 0.0)));
    vec3 bar = steel(bn, vec3(0.38, 0.42, 0.50));
    bar *= 1.0 - 0.6 * smoothstep(0.3 + len - 0.22, 0.3 + len - 0.12, p.x);
    vec4 o = pm(bar, cov(sdBarrel));
    o = over(pm(steel(sphereN(p / 0.82), vec3(0.27, 0.31, 0.38)), cov(rr - 0.82)), o);
    // The glass dome with a small light of the side colour inside.
    vec2 dome = p - vec2(-0.06, -0.05);
    float dr = length(dome);
    o = over(pm(vec3(0.04, 0.06, 0.1) * gDim, cov(dr - 0.58)), o);
    o = over(lens(dome, 0.2, gTr * 0.9), o);
    o = over(glassBall(sphereN(dome / 0.54), vec3(0.45, 0.7, 1.0), cov(dr - 0.54), 0.12), o);
    // The build ring: it fills round the ball as the turret is built.
    float ang = atan(p.x, -p.y);
    float u = mod(ang, 6.2832) / 6.2832;
    float f = build / 4.0;
    float on = step(u, f + 0.0001) * cov(abs(rr - 1.0) - 0.07);
    float done = build >= 3.99 ? 0.45 : 1.0;
    o = over(lightPm(gTr * 1.2, on * done), o);
    return o;
}

vec4 kBuilder(vec2 p) {
    vec2 q = abs(p) - vec2(0.60);
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.12;
    vec2 e = max(abs(p) - 0.46, 0.0) / 0.26;
    vec3 n = normalize(vec3(sign(p) * e, 0.7));
    vec3 st = steel(n, vec3(0.34, 0.37, 0.43));
    // Amber hazard stripes on the flat face.
    float face = 1.0 - smoothstep(0.0, 0.05, max(abs(p.x), abs(p.y)) - 0.44);
    float stripe = step(0.5, fract((p.x + p.y) * 1.5));
    vec3 hazard = mix(vec3(0.07, 0.08, 0.10), vec3(1.0, 0.64, 0.12), stripe) * (0.45 + 0.7 * clamp(dot(vec3(0.0, 0.0, 1.0), gL3), 0.0, 1.0)) * gDim;
    st = mix(st, hazard, face);
    return pm(st, cov(sd));
}

vec4 kTether(vec2 p) {
    float dpx = abs(p.y) * vPx;
    float core = exp(-sq(dpx / 0.7));
    float halo = exp(-sq(dpx / 2.0));
    float dash = 0.7 + 0.3 * step(0.5, fract(p.x / 10.0));
    float end = smoothstep(0.0, 6.0, p.x);
    vec3 rgb = vec3(0.55, 0.85, 1.0) * halo * 0.6 + vec3(0.9, 0.98, 1.0) * core * 0.9;
    float a = clamp(halo * 0.3 + core * 0.55, 0.0, 1.0);
    return vec4(rgb * dash * end * 0.8, a * dash * end * 0.55);
}

// About the signed distance to each kind's body, for the halo (decision 226): a disc, an ellipse or
// a capsule that follows the silhouette closely enough for a soft glow. Far away for the tether.
float haloSd(int k, vec2 p) {
    float rr = length(p);
    if (k == 0) return rr - 0.9;
    if (k == 1) return rr - 0.96;
    if (k == 2) return rr - 0.86;
    if (k == 3) return rr - 0.9;
    if (k == 4) return (length(vec2((p.x + 0.38) / 0.42, p.y / 0.72)) - 1.0) * 0.42;
    if (k == 5 || k == 6) return length(vec2(p.x - clamp(p.x, -0.8, -0.4), p.y)) - 0.6;
    if (k == 7) return rr - 0.8;
    if (k == 8 || k == 9) return rr - 0.92;
    if (k == 10) return rr - 0.9;
    if (k == 11) {
        float cs = cos(0.35), sn = sin(0.35);
        vec2 pr = vec2(cs * p.x + sn * p.y, -sn * p.x + cs * p.y);
        return min((length(vec2(pr.x / 1.3, pr.y / 0.4)) - 1.0) * 1.3, rr - 0.82);
    }
    if (k == 12) return rr - 1.0;
    if (k == 13) {
        vec2 q = abs(p) - vec2(0.60);
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.12;
    }
    if (k == 14) return 1e3;
    return max(abs(p.y) - 0.8, -0.05 - p.x);
}

void main() {
    float L = clamp(uLook.x, 0.0, 1.0);
    gAa = 1.0 / max(vPx, 1e-3);
    gDim = mix(0.8, 1.0, L);
    gTr = mix(vec3(0.24, 0.61, 1.0), vec3(1.0, 0.37, 0.69), vB.x);
    // The heal beam is green for either side (decision 241), its emitter halo too.
    if (int(vB.y + 0.5) == 6) gTr = vec3(0.25, 1.0, 0.5);
    // The apocalypse's own halo is orange, whatever the side (polish 4).
    if (int(vB.y + 0.5) == 10) gTr = vec3(1.0, 0.5, 0.12);
    vec2 ldw = normalize(vec2(-0.55, -0.70));
    float ca = cos(vAngle), sa = sin(vAngle);
    gLd = vec2(ca * ldw.x + sa * ldw.y, -sa * ldw.x + ca * ldw.y);
    gL3 = normalize(vec3(gLd * 0.7, 0.72));
    int k = int(vB.y + 0.5);
    vec2 p = vL;
    vec4 o = vec4(0.0);
    if (k == 0) o = kMine(p);
    else if (k == 1) o = kSeekerMine(p);
    else if (k == 2) o = kSapper(p);
    else if (k == 3) o = kGrow(p);
    else if (k == 4) o = kPush(p);
    else if (k == 5) o = kBeam(p, false);
    else if (k == 6) o = kBeam(p, true);
    else if (k == 7) o = kBead(p);
    else if (k == 8) o = kBuster(p);
    else if (k == 9) o = kFlak(p);
    else if (k == 10) o = kApocalypse(p);
    else if (k == 11) o = kSingularity(p);
    else if (k == 12) o = kTurret(p);
    else if (k == 13) o = kBuilder(p);
    else if (k == 14) o = kTether(p);
    else o = kCable(p);
    // The halo, under the object: a gaussian fall-off in the side colour from the edge to about one
    // unit out. Emissive (not dimmed by the world light), alpha well under 1 with the rgb above it.
    float outD = max(haloSd(k, p), 0.0);
    float halo = exp(-(outD * outD) / 0.16) * (1.0 - smoothstep(0.7, 1.0, outD));
    o = o + vec4(gTr * halo * 0.85, halo * 0.4) * (1.0 - o.a);
    // Polish 4: the apocalypse shell glows orange as in the old look, wide and strong, for either side.
    if (k == 10) {
        float fire = exp(-(outD * outD) / 0.3) * (1.0 - smoothstep(0.9, 1.3, outD));
        o = o + vec4(vec3(1.0, 0.42, 0.08) * fire * 0.9, fire * 0.5) * (1.0 - o.a);
    }
    if (o.a <= 0.002 && max(o.r, max(o.g, o.b)) <= 0.002) discard;
    finalColor = o * vB.z;
}`;
