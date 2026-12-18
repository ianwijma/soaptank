// The GLSL of the steel tracers (decision 205): the shot bodies and their wake, each one instanced
// quad per item in one draw call, numbers in a float texture (row = item):
//   body, texel 0: centre x, centre y, unit (layer px), angle (radians)
//   body, texel 1: side (0 player, 1 enemy), band (0xRRGGBB plus one, 0 none), look (0 slug, 1 torpedo), alpha
//   wake, texel 0: centre x, centre y, radius (layer px), alpha
// Source text only, so a test can check it without Pixi. GLSL ES 3.00 (WebGL2).
//
// A slug is a small steel capsule lit from the top left, with an optional thin band and a tracer
// streak behind it in the side colour (player blue, enemy pink). The wake is a pale soft blob.

import { SLUG_HALF_WIDTH, TORPEDO_HALF_WIDTH } from './shots-map';

export const SHOT_VERTEX = `#version 300 es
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
void main() {
    int id = gl_InstanceID;
    vec4 a = texelFetch(uData, ivec2(0, id), 0);
    vec4 b = texelFetch(uData, ivec2(1, id), 0);
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    float pxu = max(length(m[0].xy * uResolution * 0.5), 1e-3);
    float unit = max(a.z, 1e-3);
    // The quad holds the body, the halo round it (about one unit beyond the edge) and the tracer
    // behind it, with a pixel and a half to spare.
    float pad = 1.5 / (pxu * unit);
    float x0 = -4.2 - pad, x1 = 2.3 + pad, hy = 1.8 + pad;
    vec2 q = vec2(mix(x0, x1, aPosition.x * 0.5 + 0.5), aPosition.y * hy);
    float c = cos(a.w), s = sin(a.w);
    vec2 pos = a.xy + unit * vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    gl_Position = vec4((m * vec3(pos, 1.0)).xy, 0.0, 1.0);
    vL = q;
    vPx = pxu * unit;
    vAngle = a.w;
    vB = b;
}`;

export const SHOT_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vL;
flat in float vPx;
flat in float vAngle;
flat in vec4 vB;
out vec4 finalColor;
uniform vec4 uLook;

void main() {
    float L = clamp(uLook.x, 0.0, 1.0);
    float aa = 1.0 / max(vPx, 1e-3);
    float dim = mix(0.62, 1.0, L);
    vec3 tracer = mix(vec3(0.24, 0.61, 1.0), vec3(1.0, 0.37, 0.69), vB.x);
    vec2 p = vL;
    // Look 0, the slug: a capsule, a little narrower at the nose. Look 1, the torpedo: longer and
    // slimmer, a pointed nose and four fins at the tail (two seen from the side).
    bool torp = vB.z > 0.5;
    // The body's half thickness is what shots-map.ts sizes the unit by (decision 228).
    float hl = torp ? 1.25 : 0.95, hw = torp ? ${TORPEDO_HALF_WIDTH.toFixed(2)} : ${SLUG_HALF_WIDTH.toFixed(2)};
    float nose = smoothstep(0.1, 1.0, p.x / hl);
    float width = hw * (1.0 - (torp ? 0.75 : 0.35) * nose);
    float sd = length(vec2(max(abs(p.x) - (hl - hw), 0.0), p.y)) - width;
    float body = 1.0 - smoothstep(-aa, aa, sd);
    // The fins: swept triangles on both sides of the tail.
    float fin = 0.0;
    if (torp) {
        float t = clamp((-p.x - 0.1) / (hl - 0.1), 0.0, 1.0);
        float finD = max(abs(p.y) - (hw + 0.45 * t), max(-hl - p.x, p.x + 0.1));
        fin = (1.0 - smoothstep(-aa, aa, finD)) * (1.0 - body);
    }
    // The streak behind the shot: bright at the tail, thinning and fading away; the torpedo's is
    // a short propeller trail.
    float reach = torp ? 1.5 : 3.0;
    float back = clamp((-p.x - hl * 0.6) / reach, 0.0, 1.0);
    float halfW = mix(0.30, 0.04, back);
    float across = 1.0 - smoothstep(halfW * 0.4, halfW, abs(p.y));
    float along = (1.0 - back) * smoothstep(-4.2, -hl * 0.6, p.x);
    float streak = across * along * step(p.x, -hl * 0.6 + 0.001);
    float core = exp(-pow(abs(p.y) / max(halfW * 0.35, 0.02), 2.0)) * along;
    // Steel: a cylinder lit from the top left in the picture's frame, a cool dark base, one glint.
    vec2 ldWorld = normalize(vec2(-0.55, -0.70));
    float ca = cos(vAngle), sa = sin(vAngle);
    vec2 ld = vec2(ca * ldWorld.x + sa * ldWorld.y, -sa * ldWorld.x + ca * ldWorld.y);
    float ny = clamp(p.y / max(width, 1e-3), -1.0, 1.0);
    float nz = sqrt(max(1.0 - ny * ny, 0.0));
    float lit = clamp(dot(vec3(0.0, ny, nz), normalize(vec3(ld.x * 0.4, ld.y, 0.8))), 0.0, 1.0);
    vec3 steel = vec3(0.30, 0.34, 0.40) * (0.35 + 0.9 * lit);
    steel += vec3(0.85, 0.92, 1.0) * pow(lit, 14.0) * 0.8;
    // A hint of the side colour on the rim, so a slug of either side reads on pale water.
    steel = mix(steel, tracer * 0.7, 0.16 * pow(abs(ny), 3.0));
    // The effect band: a thin ring across the body.
    float bandOn = step(0.5, vB.y) * (1.0 - smoothstep(0.07, 0.07 + 2.0 * aa, abs(p.x - 0.15)));
    int bandBits = max(int(vB.y) - 1, 0);
    vec3 bandRgb = vec3(float((bandBits >> 16) & 255), float((bandBits >> 8) & 255), float(bandBits & 255)) / 255.0;
    steel = mix(steel, bandRgb * (0.55 + 0.6 * lit), bandOn);
    if (torp) {
        // The torpedo: a darker hull, the side colour as a ring near the nose and on the fins.
        steel = mix(steel * 0.85, tracer * (0.6 + 0.5 * lit), 1.0 - smoothstep(0.07, 0.07 + 2.0 * aa, abs(p.x - 0.45)));
    }
    steel *= dim;
    // A thin bright rim light in the side colour along the silhouette (emissive, so not dimmed),
    // so the dark steel reads in deep water.
    float rim = 1.0 - smoothstep(0.0, max(0.04, 0.6 * aa), -sd);
    steel = mix(steel, tracer * 1.1, 0.5 * rim);
    // Premultiplied, like the film: the body over the streak, the streak glowing (alpha under rgb).
    float glowA = clamp(streak * 0.85, 0.0, 1.0);
    vec3 glow = tracer * (0.75 + 0.9 * core) * mix(0.85, 1.0, L);
    vec4 outc = vec4(glow * glowA, glowA * 0.7);
    // The halo (decision 226): a gaussian fall-off in the side colour from the body edge to about
    // one unit out, strongest at the edge, under the body. Emissive: the world light does not dim
    // it. Alpha stays well under 1 and the rgb is above it, so it adds light over the water.
    // Its reach is capped at 16 screen pixels (the profile shrinks to fit), so a big slug does not
    // get a huge glow; a slug under that size is as it was.
    float outD = max(sd, 0.0) / min(1.0, 16.0 / max(vPx, 1e-3));
    float halo = exp(-(outD * outD) / 0.16) * (1.0 - smoothstep(0.7, 1.0, outD));
    vec4 haloPm = vec4(tracer * halo * 0.85, halo * 0.4);
    outc = outc + haloPm * (1.0 - outc.a);
    vec3 finRgb = mix(vec3(0.18, 0.21, 0.26), tracer, 0.35) * dim;
    outc = vec4(finRgb * fin, fin) + outc * (1.0 - fin);
    outc = vec4(steel * body, body) + outc * (1.0 - body);
    if (outc.a <= 0.002) discard;
    finalColor = outc * vB.w;
}`;

/** The wake: one pale soft blob per item, tinted by the depth light. */
export const WAKE_VERTEX = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform sampler2D uData;
out vec2 vL;
flat out float vAlpha;
void main() {
    vec4 a = texelFetch(uData, ivec2(0, gl_InstanceID), 0);
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    vec2 pos = a.xy + aPosition * a.z;
    gl_Position = vec4((m * vec3(pos, 1.0)).xy, 0.0, 1.0);
    vL = aPosition;
    vAlpha = a.w;
}`;

export const WAKE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vL;
flat in float vAlpha;
out vec4 finalColor;
uniform vec4 uLook;

void main() {
    float len = length(vL);
    if (len >= 1.0) discard;
    float L = clamp(uLook.x, 0.0, 1.0);
    // Pale foam: a soft disc with a faint brighter rim, paler in the shallows.
    float soft = 1.0 - len * len;
    float rim = smoothstep(0.55, 0.9, len) * (1.0 - smoothstep(0.9, 1.0, len));
    float a = vAlpha * (0.55 * soft + 0.45 * rim);
    vec3 rgb = mix(vec3(0.62, 0.78, 0.92), vec3(0.88, 0.96, 1.0), L);
    finalColor = vec4(rgb * a, a);
}`;
