// The GLSL of the droplets and tiny bubbles a pop throws (package 6, decision 255, decision 201:
// live by shader). One instanced quad each, all in one draw call; the numbers are in a float
// texture of two texels per item (row = item):
//   texel 0: centre x, centre y, radius (layer px), alpha
//   texel 1: kind (0 droplet, 1 tiny bubble), seed (0..1), tint (0 player blue, 1 enemy pink, 2 piñata green), spare
// Source text only, so a test can check it without Pixi. GLSL ES 3.00 (WebGL2).
//
// A droplet is a small water bead: nearly clear, a dark-blue edge, a hard specular spot top left and
// a bright caustic on the side away from the light. A tiny bubble is a miniature of the film: a
// faint veil, a thin rim with a little colour and one glint.

export const POP_VERTEX = `#version 300 es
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
flat out vec4 vA;
flat out vec4 vB;
void main() {
    int id = gl_InstanceID;
    vec4 a = texelFetch(uData, ivec2(0, id), 0);
    vec4 b = texelFetch(uData, ivec2(1, id), 0);
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    float pxu = max(length(m[0].xy * uResolution * 0.5), 1e-3);
    // The quad reaches a pixel and a half past the circle, for the soft edge.
    float reach = a.z + 1.5 / pxu;
    vec2 pos = a.xy + aPosition * reach;
    gl_Position = vec4((m * vec3(pos, 1.0)).xy, 0.0, 1.0);
    vL = aPosition * reach / max(a.z, 1e-3);
    vPx = pxu * a.z;
    vA = a;
    vB = b;
}`;

export const POP_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vL;
flat in float vPx;
flat in vec4 vA;
flat in vec4 vB;
out vec4 finalColor;
uniform vec4 uLook;

void main() {
    float len = length(vL);
    float cov = clamp((1.0 - len) * vPx + 0.5, 0.0, 1.0);
    if (cov <= 0.0) discard;
    float L = clamp(uLook.x, 0.0, 1.0);
    float rn = min(len, 0.999);
    float nz = sqrt(1.0 - rn * rn);
    float fr = 1.0 - nz;
    // vB.z: 0 player blue, 1 enemy pink, 2 piñata green (decisions 240 and 242).
    float pk = step(1.5, vB.z);
    vec3 team = mix(mix(vec3(0.55, 0.78, 1.0), vec3(1.0, 0.55, 0.80), min(vB.z, 1.0)), vec3(0.50, 1.0, 0.30), pk);
    vec3 deep = mix(mix(vec3(0.16, 0.45, 0.90), vec3(0.88, 0.28, 0.62), min(vB.z, 1.0)), vec3(0.14, 0.80, 0.12), pk);
    float dim = mix(0.6, 1.0, L);
    vec3 rgb;
    float a;
    if (vB.x < 0.5) {
        // A droplet: refraction turns the light round, so the bead is dark at the lit rim, with a
        // bright caustic on the far side and one hard specular spot.
        vec2 ld = normalize(vec2(-0.55, -0.70));
        float spot = exp(-pow(length(vL - ld * 0.46) / 0.20, 2.0));
        float caustic = exp(-pow(length(vL + ld * 0.42) / 0.34, 2.0));
        float edge = smoothstep(0.55, 1.0, rn);
        // Clear water: only a hint of the team's colour (pink for an enemy), a thin darker rim, a
        // pale caustic and a hard highlight.
        vec3 water = mix(vec3(0.80, 0.93, 1.0), team, 0.14 + 0.12 * min(vB.z, 1.0) + 0.30 * pk);
        rgb = water * (0.05 + 0.34 * caustic) + mix(vec3(0.20, 0.40, 0.60), deep, 0.25) * edge * edge * 0.30
            + vec3(1.0) * spot * 1.0;
        a = clamp(0.10 + 0.30 * edge * edge + 0.30 * caustic + spot, 0.0, 1.0);
        rgb *= dim;
    } else {
        // A tiny bubble: veil, rim, glint.
        float rim = smoothstep(0.72, 1.0, rn);
        float glint = exp(-pow(length(vL - normalize(vec2(-0.62, -0.78)) * 0.62) / 0.17, 2.0));
        float va = 0.05 + 0.22 * fr * fr;
        rgb = team * va + deep * rim * rim * 0.30 + vec3(0.97, 0.99, 1.0) * glint * 0.8;
        a = clamp(va + rim * rim * 0.34 + glint * 0.7, 0.0, 1.0);
        rgb *= dim;
    }
    float k = cov * vA.w;
    // Premultiplied, like the film.
    finalColor = vec4(rgb * k, a * k);
}`;
