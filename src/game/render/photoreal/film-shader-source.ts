// The GLSL of the tank film (route B, docs/photoreal-test-spec.md, package 8): source text only, so
// a test can check it without Pixi. GLSL ES 3.00 (WebGL2).
//
// One instanced quad per bubble, all bubbles of all tanks in one draw call. The bubbles are in a
// float data texture (`film-data.ts`: four texels per bubble); the vertex shader reads its bubble
// by `gl_InstanceID`, so there are no instance attributes and no uniform arrays: the uniform
// vectors are a dozen in the vertex shader (three mat3, the resolution) and two in the fragment
// shader, far under the 224 of WebGL2's minimum (iPhone).
//
// Target look: `design/photoreal-lab/out/round2/bubbles/L1.png`, the "Soap film" (decision 180),
// composed as the lab's "layer" mode: what is under the film (the gun, the reef) stays visible and
// the film only adds a faint tint, a soft rim, two small window highlights and a lens.
//
// Cost per covered pixel: one data-texture read per neighbour of the bubble (a bubble has two to
// four, at most eight; no other loop), three reads of the reef (the pixel unlensed, and two lensed
// ones), and about 120 ALU. A bubble of radius R px costs about (2R + 3)^2 of those pixels, and a
// pixel another bubble of the tank owns is discarded after the neighbour reads.

/** The vertex shader: places bubble `gl_InstanceID`'s quad, and hands its data on unchanged. */
export const FILM_VERTEX = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uResolution;
uniform sampler2D uData;
out vec2 vP;
flat out float vPix;
flat out float vId;
flat out vec4 vA;
flat out vec4 vB;
flat out vec4 vN0;
flat out vec4 vN1;
void main() {
    int id = gl_InstanceID;
    vec4 a = texelFetch(uData, ivec2(0, id), 0);
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    // Device pixels per layer unit: the edge lines and highlights are drawn in pixels.
    float pxu = max(length(m[0].xy * uResolution * 0.5), 1e-3);
    // The quad reaches a pixel and a half past the circle, for the soft edge.
    vec2 pos = a.xy + aPosition * (a.z + 1.5 / pxu);
    gl_Position = vec4((m * vec3(pos, 1.0)).xy, 0.0, 1.0);
    vP = pos;
    vPix = pxu;
    vId = float(id);
    vA = a;
    vB = texelFetch(uData, ivec2(1, id), 0);
    vN0 = texelFetch(uData, ivec2(2, id), 0);
    vN1 = texelFetch(uData, ivec2(3, id), 0);
}`;

/**
 * The fragment shader. `uView`: a layer point p is at uv `(p + uView.xy) / uView.zw` of the reef
 * picture (the visible area). `uLook`: x world light (1 light water, 0 deep), y time in seconds.
 */
export const FILM_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vP;
flat in float vPix;
flat in float vId;
flat in vec4 vA;
flat in vec4 vB;
flat in vec4 vN0;
flat in vec4 vN1;
out vec4 finalColor;
uniform sampler2D uData;
uniform sampler2D uBg;
uniform vec4 uView;
uniform vec4 uLook;

// Light blue for the player (decision 177), warm pink for enemies; the deeper tone is the rim's.
vec3 teamLight(float t) { return mix(vec3(0.50, 0.74, 1.00), vec3(1.00, 0.46, 0.74), t); }
vec3 teamDeep(float t) { return mix(vec3(0.16, 0.48, 0.95), vec3(0.90, 0.26, 0.60), t); }
vec3 interference(float thickness, float c) {
    // 2 pi * 1.33 over the red, green and blue wavelengths in nm, as one vector.
    vec3 s = sin(vec3(0.012857, 0.015709, 0.018571) * thickness * c);
    return s * s;
}
// A small rounded window, in pixels: 1 inside, 0 outside, one pixel of edge.
float window(vec2 p, vec2 size) {
    float r = min(size.x, size.y) * 0.5;
    vec2 b = abs(p) - size + r;
    return clamp(0.5 - (length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - r), 0.0, 1.0);
}

void main() {
    vec2 P = vP;
    float R = vA.z;
    vec2 d = P - vA.xy;
    float len = length(d);
    float p1 = len * len - R * R;

    // Ownership: where bubbles of one tank overlap, the one with the smallest power distance
    // draws the pixel (ties: the smaller index), so nothing is drawn twice. p2 and p3 are the next
    // two, which give the shared wall and the junction.
    float p2 = 1e9, p3 = 1e9;
    vec2 c2 = vec2(0.0), c3 = vec2(0.0);
    float R2 = 1.0, R3 = 1.0;
    for (int k = 0; k < 8; k++) {
        float nf = k < 4 ? vN0[k] : vN1[k - 4];
        if (nf < 0.0) break;
        vec4 nb = texelFetch(uData, ivec2(0, int(nf)), 0);
        vec2 e = P - nb.xy;
        float pj = dot(e, e) - nb.z * nb.z;
        if (pj < p1 || (pj == p1 && nf < vId)) discard;
        if (pj < p2) { p3 = p2; c3 = c2; R3 = R2; p2 = pj; c2 = nb.xy; R2 = nb.z; }
        else if (pj < p3) { p3 = pj; c3 = nb.xy; R3 = nb.z; }
    }

    float pxu = vPix;
    float cov = clamp(0.5 - (len - R) * pxu, 0.0, 1.0);
    if (cov <= 0.0) discard;

    float L = clamp(uLook.x, 0.0, 1.0);
    float deepK = 1.0 - L;
    // Deep water: cooler tones, dimmer rims and highlights, but a faint cold rim so the film reads.
    vec3 cold = vec3(0.45, 0.64, 0.95);
    // The team keeps its warmth at depth (pink stays pink): the player cools more than the enemy.
    float coolK = deepK * mix(0.35, 0.0, vA.w);
    vec3 tc = mix(teamLight(vA.w), cold, coolK);
    vec3 deep = mix(teamDeep(vA.w), cold * 0.55, coolK);
    float hlK = mix(0.45, 1.0, L);
    float rimK = mix(0.75, 1.0, L);
    // The own bubble (tint 0) stays easy to find in deep water: a colder, stronger rim and a
    // brighter lit edge that grow with the depth. Not the body tint, not the window highlights.
    float lift = deepK * (1.0 - vA.w);
    deep *= 1.0 + 0.7 * lift;
    float edgeK = mix(hlK, 1.0, 0.85 * lift);

    float rn = min(len / R, 0.999);
    vec2 q = d / R;
    float nz = sqrt(1.0 - rn * rn);
    float fr = 1.0 - nz;
    float Rp = R * pxu;

    // The body veil: faint in the middle (about 3.5%), growing softly towards the rim.
    // Enemies (vA.w = 1) are warm pink at every depth (decision 177): a little more tint in the
    // middle and at the rim than the player's, whose middle stays as faint as before.
    float va = (0.035 * (1.0 + 2.8 * vA.w) + 0.27 * fr * fr * (1.0 + 0.5 * vA.w)) * mix(1.2, 1.0, L);
    // The rim: a soft gradient over the outer 18% of the radius, the deeper team colour.
    float rimW = smoothstep(0.80, 1.0, rn);
    // Stronger on the shaded side (away from the light), so it never reads as an even ring.
    float ra = rimW * rimW * 0.24 * rimK * (1.0 + 1.4 * lift + 0.4 * vA.w) * (0.65 + 0.35 * (1.0 - dot(q / max(rn, 1e-3), vec2(-0.62, -0.78))) * 0.5);
    // A thin edge: bright only on the lit side (top left), a faint dark one on the far side.
    vec2 n = q / max(rn, 1e-3);
    float lit = smoothstep(-0.15, 0.75, dot(n, vec2(-0.62, -0.78)));
    float edge = exp(-pow((1.0 - rn) * Rp / 1.1, 2.0));
    float shade = edge * (1.0 - lit) * 0.20;
    vec3 add = mix(vec3(0.93, 0.97, 1.0), tc, mix(0.25, 0.6, vA.w)) * edge * lit * 0.55 * edgeK;
    add += mix(vec3(0.30, 0.50, 0.90), vec3(0.95, 0.40, 0.70), vA.w) * rimW * rimW
         * (0.20 * deepK * (1.0 + 1.2 * lift) + 0.07 * vA.w);
    // On dark water a pink veil alone reads purple: enemies get a light pink glow in their body.
    add += vec3(1.0, 0.58, 0.80) * (0.04 + 0.12 * fr * fr) * vA.w * deepK;
    // A gun bubble (vB.z = 1) sits over today's gold ring: the film's glow lifts the ring, more so in
    // deep water where the baked ring is dim, so the gun reads at a glance at every depth.
    float ringBand = smoothstep(0.60, 0.72, rn) * (1.0 - smoothstep(0.96, 1.0, rn));
    add += vec3(1.0, 0.80, 0.36) * ringBand * vB.z * (0.10 + 0.34 * deepK);
    // A calm interference sheen, only near the rim; it only drifts.
    float thickness = 300.0 + 70.0 * sin(vB.x * 6.28 + q.x * 2.1 - q.y * 1.3 + uLook.y * 0.25);
    vec3 I = interference(thickness, nz);
    add += (I - dot(I, vec3(0.333))) * 0.10 * rimW * mix(0.6, 1.0, L);

    // Two small window highlights (top left, a smaller one lower right): their size is a share of
    // the bubble but clamped in pixels, so a big bubble does not smear one over its face.
    float s1 = clamp(0.11 * Rp, 1.2, 6.0);
    float s2 = max(s1 * 0.5, 0.9);
    float hl = window((q - vec2(-0.38, -0.44)) * Rp, vec2(s1, s1 * 0.62)) * 0.60
             + window((q - vec2(0.42, 0.46)) * Rp, vec2(s2, s2 * 0.8)) * 0.35;
    add += vec3(0.97, 0.99, 1.0) * hl * hlK * smoothstep(5.0, 14.0, Rp);

    // The shared wall of two bubbles, a faint line about a pixel wide; brighter where three meet.
    if (p2 < 1e8) {
        float cd = length(c2 - vA.xy) + 1e-3;
        float wall = (1.0 - smoothstep(0.35, 1.3, abs(p1 - p2) / (2.0 * cd) * pxu))
                   * clamp(0.5 - (length(P - c2) - R2) * pxu, 0.0, 1.0);
        float junc = 0.0;
        if (p3 < 1e8) {
            float cd3 = length(c3 - vA.xy) + 1e-3;
            junc = wall * (1.0 - smoothstep(0.8, 3.2, abs(p1 - p3) / (2.0 * cd3) * pxu))
                 * clamp(0.5 - (length(P - c3) - R3) * pxu, 0.0, 1.0);
        }
        add += mix(vec3(0.85, 0.93, 1.0), tc, 0.4) * wall * 0.22 * mix(0.6, 1.0, L)
             + vec3(0.95, 1.0, 1.0) * junc * 0.35;
    }

    // The lens: the reef behind, looked at slightly displaced, more so near the rim. Only the
    // difference to the unlensed reef is added, as the layer is drawn over the reef and the guns.
    vec2 uv0 = (P + uView.xy) / uView.zw;
    vec3 bg0 = texture(uBg, uv0).rgb;
    // uLook.z is the lens: 0 when the reef gives no picture (the film then adds no refraction).
    vec2 off = q * R * 0.16 * fr * uLook.z / uView.zw;
    vec3 refr = mix(texture(uBg, uv0 - off).rgb, texture(uBg, uv0 - off * 1.7).rgb, 0.5);

    float A = 1.0 - (1.0 - va) * (1.0 - ra) * (1.0 - shade);
    vec3 rgb = tc * va + deep * ra * (1.0 - va) + add + (refr - bg0) * (1.0 - A);
    float k = cov * vB.y;
    finalColor = vec4(max(rgb, 0.0) * k, A * k);}`;

/** The uniform vectors a shader source declares (a mat3 is 3, a mat4 4; samplers are none). */
export function countUniformVectors(source: string): number {
  let total = 0;
  const pattern =
    /uniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*;/g;
  const size: Record<string, number> = {
    float: 1,
    int: 1,
    bool: 1,
    vec2: 1,
    vec3: 1,
    vec4: 1,
    mat2: 2,
    mat3: 3,
    mat4: 4,
  };
  for (const [, type, , length] of source.matchAll(pattern))
    total += (size[type!] ?? 0) * (length ? Number(length) : 1);
  return total;
}
