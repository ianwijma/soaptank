// The GLSL of the live guns (docs/photoreal-test-spec.md, package 9): source text only, so a test
// can check it without Pixi. GLSL ES 3.00 (WebGL2).
//
// One instanced draw per model in view: the vertex data is the model (and a flat shadow quad in the
// same index list, drawn first), one instance per gun of that model with its place, turn, alpha,
// side and recoil. There is no depth buffer: the triangles are sorted back to front once at load
// (`gun-geometry.ts`), which is right for a view from above because the gun only turns round the
// view axis.
//
// Shading is metal/roughness PBR, light: colour, normal (a tangent frame from derivatives, so the
// file needs no tangents) and ORM maps (occlusion R, roughness G, metallic B), one key light, and a
// small procedural environment (a sky dome, sand below, two soft boxes) that the metal reflects.
// The light is fixed in the world: the gun turns, its highlights do not. The world light dims and
// cools the key, the dome and the sand with the depth. The accent paint (vertex attribute
// `_ACCENT`) takes the side's colour: player blue, enemy pink. The steel gets no film tint of its own.

export const GUN_VERTEX = `#version 300 es
precision highp float;
in vec3 aPosition;
in vec3 aNormal;
in vec2 aUv;
in vec2 aKind;
in vec4 aI0;
in vec4 aI1;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uGun;
out vec3 vW;
out vec3 vN;
out vec2 vUv;
out float vAccent;
out float vKind;
flat out vec3 vInst;
void main() {
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    float c = cos(aI0.w), s = sin(aI0.w);
    mat2 R = mat2(c, s, -s, c);
    float u = aI0.z;
    bool shadow = aKind.y > 0.5;
    // The gun turns with its aim and is kicked back along the barrel; the shadow lies on the water
    // and falls to the lower right, the same whatever the aim (the light is fixed in the world).
    vec2 local = vec2(aPosition.x - (shadow ? 0.0 : aI1.z), aPosition.y);
    vec2 pos = aI0.xy + R * local * u + (shadow ? uGun.yz * u : vec2(0.0));
    gl_Position = vec4((m * vec3(pos, 1.0)).xy, 0.0, 1.0);
    vW = vec3(R * local * u, aPosition.z * u);
    vN = vec3(R * aNormal.xy, aNormal.z);
    vUv = aUv;
    vAccent = aKind.x;
    vKind = aKind.y;
    // alpha, side (0 player, 1 enemy), and the accent colour of a weapon that keeps its own (a
    // packed 24-bit 0xRRGGBB plus one; 0 means the side's colour).
    vInst = vec3(aI1.xy, aI1.w);
}`;

export const GUN_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec3 vW;
in vec3 vN;
in vec2 vUv;
in float vAccent;
in float vKind;
flat in vec3 vInst;
out vec4 finalColor;
uniform sampler2D uBase;
uniform sampler2D uNormalMap;
uniform sampler2D uOrm;
uniform sampler2D uMask;
uniform vec4 uGun;

// A normal map's green is up in the image, but glTF's v runs down it: the bitangent is turned.
const float NORMAL_Y = -1.0;
const vec3 KEY_DIR = vec3(-0.46, -0.58, 0.67);
const vec3 FILL_DIR = vec3(0.62, 0.52, 0.58);

// The small environment: z is towards the viewer (up out of the water). L is the world light.
vec3 environment(vec3 r, float rough, float L) {
    // A dim studio under the water: dark in general, so the metal shows contrast, with the light
    // coming from boxes. The sky is a little brighter above, the sand's bounce lights from below.
    vec3 zenith = mix(vec3(0.06, 0.09, 0.16), vec3(0.46, 0.50, 0.55), L);
    vec3 horizon = mix(vec3(0.03, 0.05, 0.09), vec3(0.20, 0.25, 0.30), L);
    vec3 ground = mix(vec3(0.02, 0.025, 0.04), vec3(0.24, 0.20, 0.13), L);
    float h = clamp(r.z, -1.0, 1.0);
    vec3 c = h > 0.0 ? mix(horizon, zenith, pow(h, 0.8)) : mix(horizon, ground, pow(-h, 0.5));
    float sharp = mix(140.0, 6.0, rough * rough);
    float dk = max(dot(r, normalize(KEY_DIR)), 0.0);
    float df = max(dot(r, normalize(FILL_DIR)), 0.0);
    // The key box: a broad soft glow with a hot core; the fill box: cool and weaker, opposite.
    float key = pow(dk, sharp * 0.3) * 1.2 + pow(dk, sharp) * 10.0;
    float fill = pow(df, sharp * 0.4) * 0.8 + pow(df, sharp * 1.5) * 2.0;
    // A long thin strip light across the top: lines of light run along the barrels.
    float strip = smoothstep(0.55, 0.9, r.z) * smoothstep(0.30, 0.0, abs(r.y - 0.15)) * 0.9;
    float lightK = mix(0.45, 1.0, L);
    return c + lightK * (vec3(1.0, 0.97, 0.90) * key + vec3(0.80, 0.88, 1.0) * fill + vec3(0.9, 0.95, 1.0) * strip);
}

float ggx(float NoH, float a) {
    float a2 = a * a;
    float d = NoH * NoH * (a2 - 1.0) + 1.0;
    return a2 / (3.14159265 * d * d + 1e-5);
}
float vis(float NoV, float NoL, float a) {
    float a2 = a * a;
    float gv = NoL * sqrt(NoV * NoV * (1.0 - a2) + a2);
    float gl = NoV * sqrt(NoL * NoL * (1.0 - a2) + a2);
    return 0.5 / (gv + gl + 1e-5);
}

void main() {
    // The tangent frame from the screen derivatives (Schueler): no tangents in the file.
    vec3 N = normalize(vN);
    vec3 dp1 = dFdx(vW), dp2 = dFdy(vW);
    vec2 du1 = dFdx(vUv), du2 = dFdy(vUv);
    vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
    vec3 T = dp2perp * du1.x + dp1perp * du2.x;
    vec3 B = dp2perp * du1.y + dp1perp * du2.y;
    float invmax = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
    mat3 TBN = mat3(T * invmax, B * invmax, N);

    float L = clamp(uGun.x, 0.0, 1.0);
    float alpha = vInst.x;

    if (vKind > 0.5) {
        // The contact shadow: the footprint, soft, dark blue, weaker in the dark.
        float cover = texture(uMask, vUv).a;
        float a = cover * 0.55 * alpha * mix(0.6, 1.0, L);
        finalColor = vec4(vec3(0.0, 0.02, 0.06) * a, a);
        return;
    }

    vec3 base = pow(texture(uBase, vUv).rgb, vec3(2.2));
    vec3 orm = texture(uOrm, vUv).rgb;
    float ao = orm.r;
    float rough = clamp(orm.g, 0.06, 1.0);
    float metal = orm.b;

    // The accent paint takes the side's colour (player blue, enemy pink); it is paint, not metal.
    float acc = smoothstep(0.35, 0.65, vAccent);
    vec3 team = mix(vec3(0.06, 0.27, 0.95), vec3(0.95, 0.12, 0.50), vInst.y);
    if (vInst.z > 0.5) {
        float pk = vInst.z - 1.0;
        float pr = floor(pk / 65536.0), pg = floor(mod(pk / 256.0, 256.0)), pb = mod(pk, 256.0);
        team = pow(vec3(pr, pg, pb) / 255.0, vec3(2.2));
    }
    float lum = dot(base, vec3(0.30, 0.59, 0.11));
    // Only the accent vertices take it, and only half way: the model's own colour stays.
    base = mix(base, team * (0.25 + 1.3 * lum), 0.5 * acc);
    metal *= 1.0 - 0.4 * acc;
    rough = mix(rough, max(rough, 0.3), acc);

    vec3 tn = texture(uNormalMap, vUv).xyz * 2.0 - 1.0;
    tn.xy *= vec2(1.0, NORMAL_Y);
    N = normalize(TBN * tn);

    vec3 V = vec3(0.0, 0.0, 1.0);
    vec3 Ld = normalize(KEY_DIR);
    vec3 H = normalize(Ld + V);
    float NoV = max(dot(N, V), 1e-3);
    float NoL = max(dot(N, Ld), 0.0);
    float NoH = max(dot(N, H), 0.0);
    float a = rough * rough;

    vec3 keyCol = mix(vec3(0.55, 0.72, 1.0), vec3(1.0, 0.96, 0.88), L) * mix(0.45, 1.25, L);
    vec3 F0 = mix(vec3(0.04), base, metal);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - clamp(dot(H, V), 0.0, 1.0), 5.0);
    vec3 spec = ggx(NoH, a) * vis(NoV, NoL, a) * F * NoL * keyCol * 3.14159265;
    vec3 diffuse = (1.0 - metal) * base * (keyCol * NoL + environment(N, 1.0, L) * 0.8);

    vec3 R = reflect(-V, N);
    vec3 Fe = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - NoV, 5.0);
    vec3 refl = environment(R, rough, L) * Fe * mix(1.0, ao, 0.85);

    // Grooves go dark (the occlusion map in full, squared a little), the lit steel gets a bright lift.
    float occ = mix(ao, ao * ao, 0.8);
    // Deep water: the metal must still read at phone size. A little more reflection and speculars and
    // a cold rim light on the edges that turn away (the colour of the film's cold rim); the grooves
    // and the shadow side stay dark (the rim light is scaled by the occlusion too).
    float deepK = 1.0 - L;
    vec3 cold = vec3(0.45, 0.64, 0.95);
    float edgeK = pow(1.0 - NoV, 1.8);
    vec3 col = diffuse * occ * (1.0 + 0.35 * deepK)
             + spec * 1.35 * mix(0.5, 1.0, occ) * (1.0 + 0.6 * deepK)
             + refl * 1.45 * occ * (1.0 + 0.8 * deepK);
    col += cold * (edgeK * 0.6 + 0.02) * deepK * occ * occ;
    // A light clear film over the steel: a faint, even sheen, the only thing the bubble adds on it.
    col += vec3(0.012, 0.016, 0.022) * mix(0.4, 1.0, L);
    // A filmic shoulder (ACES fit), then the screen's gamma.
    col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), 0.0, 1.0);
    col = pow(col, vec3(1.0 / 2.2));
    // The tone curve pales colour: give brass and paint back some of their saturation.
    float grey = dot(col, vec3(0.30, 0.59, 0.11));
    col = clamp(mix(vec3(grey), col, 1.3), 0.0, 1.0);
    finalColor = vec4(col * alpha, alpha);
}`;
