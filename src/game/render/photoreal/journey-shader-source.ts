// The GLSL of the pinch-off journey (docs/photoreal-journey-spec.md): source text only, so a test can
// read it without Pixi. GLSL ES 3.00 (WebGL2).
//
// One full-view quad draws the film of arena A (the one the tank leaves), arena B (the one it enters)
// and the tank's own bubble, as one smooth union. The look is the arena edge of `arena-film.ts`
// (the strip `arena-film.webp` by angle and by depth from the wall, a faint veil, a soft pixel-wide
// edge), evaluated on the bent shape. With every bend at zero it gives `ArenaFilm`'s pixels.
//
// Cost per covered pixel, counted from the source below (see `JOURNEY_COST`): three blob shapes
// (about 22 ALU each: no trigonometry, the angles of the wobble modes come from the unit vector by
// the double angle recurrence), two smooth minima, one gradient (`dFdx`, `dFdy`), two strip reads,
// and inside the own bubble two reef reads for the lens. About 95 ALU and 2 texture reads
// outside the own bubble; 4 reads inside it (its disc is a small part of the view). Within the
// bent edge band (a bump, a ripple or wobble modes, near the wall only) each bent blob adds about
// 90 ALU (modes 30, bump with one `atan` 25, two ripples with two `atan` 40), so the worst pixel is
// about 250 ALU. That is over the spec's 80 ALU and 3 reads target (reported as a deviation).

import { ARENA_RIM_GLSL } from './arena-rim-glsl';

/** The numbers the report quotes; `tests/journey-shader.test.ts` checks them against the source. */
export const JOURNEY_COST = {
  /** Rough ALU operations of one covered pixel outside the own bubble. */
  alu: 95,
  /** Texture reads outside and inside the own bubble. */
  readsOutside: 2,
  readsInside: 4,
} as const;

/** One quad over the view, in layer pixels. */
export const JOURNEY_VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
out vec2 vLocal;
out float vPixels;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uResolution;
void main() {
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vLocal = aPosition;
    vPixels = length(m[0].xy * uResolution * 0.5);
}`;

/**
 * The film. Uniforms per film shape (A, T the own bubble, B), `c`: centre, radius and on; `m0, m1`:
 * the wobble modes 2 to 5 as fractions of the radius (cos, sin pairs); `bu`: bump direction, half
 * width, amplitude; `rd`, `rp`: the two ripple directions, and the ripple's amplitude, width, wave number.
 */
export const JOURNEY_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vLocal;
in float vPixels;
out vec4 finalColor;
uniform sampler2D uStrip;
uniform sampler2D uBg;
uniform vec4 uView;
uniform vec4 uCA, uMA0, uMA1, uBA, uRDA, uRPA;
uniform vec4 uCT, uMT0, uMT1, uBT, uRDT, uRPT;
uniform vec4 uCB, uMB0, uMB1, uBB, uRDB, uRPB;
// x neck width, y join width, z shared wall amount, w its hole
uniform vec4 uK;
// x where the wall lets go, y share of the gradient correction, z colour band spin, w lab scale (rb / 164)
uniform vec4 uWall;
// bands (layer px) of A, the own bubble and B, and the film's alpha
uniform vec4 uBands;
uniform vec4 uVeil;
// x lens on (0 or 1)
uniform vec4 uLook;
// x, y where the neck snapped (layer px), z how bright the snap still is, w its reach
uniform vec4 uSnap;
// The rim vectors of arena A and B, as the arena film has them: time, breathing, shimmer, dark water.
uniform vec4 uRimA, uRimB;
${ARENA_RIM_GLSL}
float smin(float a, float b, float k) {
    if (k <= 0.0) return min(a, b);
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
}

// Distance from the shape's edge, negative inside: radius plus the wobble modes, a bump or dent
// near the edge, and two ripples running round it (the lab's blobD).
float blobD(vec2 p, vec4 c, vec4 m0, vec4 m1, vec4 bu, vec4 rd, vec4 rp) {
    // c.w: 0 off, 1 a plain circle, 2 bent (modes, bump or ripple).
    if (c.w < 0.5) return 1e5;
    vec2 q = p - c.xy;
    float L = length(q);
    // Far inside and far outside the film is not bent: the colour there does not depend on it.
    if (c.w < 1.5 || L < 0.6 * c.z || L > 1.5 * c.z) return L - c.z;
    vec2 u = q / max(L, 1e-3);
    float c2 = u.x * u.x - u.y * u.y, s2 = 2.0 * u.x * u.y;
    float c3 = c2 * u.x - s2 * u.y, s3 = s2 * u.x + c2 * u.y;
    float c4 = c3 * u.x - s3 * u.y, s4 = s3 * u.x + c3 * u.y;
    float c5 = c4 * u.x - s4 * u.y, s5 = s4 * u.x + c4 * u.y;
    // Every bend runs out before that depth (and below the film's band): a step would show as a line.
    float dr = (dot(m0, vec4(c2, s2, c3, s3)) + dot(m1, vec4(c4, s4, c5, s5))) * c.z
        * smoothstep(0.6 * c.z, 0.78 * c.z, L);
    // A bump and a ripple are nothing further than 3.2 of their widths along the wall (exp(-10)):
    // the cosine of that angle, at least 1 - x * x / 2, spares most of the wall their arctangents.
    if (bu.w != 0.0 && dot(u, bu.xy) > 1.0 - 5.2 * bu.z * bu.z) {
        float da = atan(u.x * bu.y - u.y * bu.x, dot(u, bu.xy)) / bu.z;
        // Deeper than the film's band (0.18 of the radius), or the bend tears a dark spot into it.
        float span = clamp(max(160.0 * uWall.w, 1.6 * abs(bu.w)), 0.3 * c.z, 0.4 * c.z);
        dr += bu.w * exp(-da * da) * smoothstep(c.z - span, c.z - 0.2 * span, L);
    }
    if (rp.x != 0.0 && max(dot(u, rd.xy), dot(u, rd.zw)) > 1.0 - 5.2 * rp.y * rp.y) {
        float d1 = atan(u.x * rd.y - u.y * rd.x, dot(u, rd.xy));
        float d2 = atan(u.x * rd.w - u.y * rd.z, dot(u, rd.zw));
        float span = min(c.z * 0.4, 260.0 * uWall.w);
        dr += rp.x * (cos(d1 * rp.z) * exp(-d1 * d1 / (rp.y * rp.y))
                    + cos(d2 * rp.z) * exp(-d2 * d2 / (rp.y * rp.y)))
            * smoothstep(c.z - span, c.z - 0.25 * span, L);
    }
    return L - (c.z + dr);
}

void main() {
    vec2 p = vLocal;
    float dA = blobD(p, uCA, uMA0, uMA1, uBA, uRDA, uRPA);
    float dT = blobD(p, uCT, uMT0, uMT1, uBT, uRDT, uRPT);
    float dB = blobD(p, uCB, uMB0, uMB1, uBB, uRDB, uRPB);
    float s = smin(smin(dA, dT, uK.x), dB, uK.y);

    // The signed distance in layer units: the union's field is not a true distance, so it is
    // divided by its gradient, as the lab does; a share that is 0 for plain circles keeps the
    // result equal to the arena film's.
    float g = length(vec2(dFdx(s), dFdy(s))) * vPixels;
    float inside = -s / mix(1.0, max(g, 0.15), uWall.y);
    float coverage = clamp(inside * vPixels + 0.5, 0.0, 1.0);

    // Open reef, past the wall's halo and away from the bubble and the snap: nothing is drawn. (The
    // bubble's shadow ends within 2 of its radii, its share of the film's stretch within 6.)
    bool nearBubble = uCT.w > 0.5 && dot(p - uCT.xy, p - uCT.xy) < 36.0 * uCT.z * uCT.z;
    if (inside < -45.0 * max(uBands.x, uBands.z) / 78.0 && !nearBubble && uSnap.z <= 0.0) {
        finalColor = vec4(0.0);
        return;
    }

    // Who owns the pixel: the nearer arena, or the own bubble where it is nearer than that, with a
    // soft change over a short way, longer along a neck, so no seam shows where it leaves the edge.
    bool useA = dA <= dB;
    float dBig = min(dA, dB);
    vec2 cBig = useA ? uCA.xy : uCB.xy;
    float bandBig = useA ? uBands.x : uBands.z;
    float own = uCT.w > 0.5 ? (dBig - dT) / max(0.18 * uCT.z + 0.15 * uK.x, 1.0) : -20.0;
    float wT = own > -8.0 ? 1.0 / (1.0 + exp(-min(own, 20.0))) : 0.0;
    vec2 qb = p - cBig;
    float angBig = atan(qb.y, qb.x);
    // The film thins along the stretch near the tank: its colour bands slide towards the rim.
    float thin = uLook.y > 0.0 && nearBubble
        ? uLook.y * exp(-pow(length(p - uCT.xy) / (2.4 * uCT.z), 2.0)) : 0.0;
    float yBig = clamp(inside / bandBig * (1.0 - 0.5 * thin), 0.0, 1.0);
    vec4 film = textureLod(uStrip, vec2(angBig * 0.15915494 + 0.5, yBig), 0.0);
    if (wT > 0.003) {
        vec2 qt = p - uCT.xy;
        vec4 filmT = textureLod(uStrip, vec2(atan(qt.y, qt.x) * 0.15915494 + 0.5 + uWall.z * 0.15915494,
                                              clamp(inside / uBands.y, 0.0, 1.0)), 0.0);
        film = mix(film, filmT, wT);
    }
    // A moving shimmer on the thinned film.
    if (thin > 0.0) {
        float shimmer = thin * (1.0 - yBig) * (0.55 + 0.45 * sin(inside * 0.09 - uLook.z * 0.3 + angBig * 2.0));
        film += vec4(0.62, 0.82, 0.95, 0.5) * shimmer * 0.4;
    }
    // The neck and the own bubble keep the light the arena has at its wall.
    vec4 rimBig = useA ? uRimA : uRimB;
    vec4 veil = arenaVeil(uVeil, length(qb) / (useA ? uCA.z : uCB.z), rimBig.w) * coverage;
    vec4 col = film * coverage + veil * (1.0 - film.a * coverage);

    // The clear rim of the arena film (decision 230): line, sheen and outer halo on the bent wall,
    // in field units (the band is 78 field units wide), left out where the own bubble owns the pixel.
    float rimUnit = max(mix(bandBig, uBands.y, wT) / 78.0, 1e-4);
    if (abs(inside) < 130.0 * rimUnit && wT < 0.999) {
        vec4 rimLight = arenaRim(inside / rimUnit, angBig, vPixels * rimUnit, 0.0,
                                 rimBig) * (1.0 - wT);
        col = rimLight + col * (1.0 - rimLight.a);
    }

    // The lens of the own bubble: the reef behind, looked at slightly displaced, more so near the rim;
    // only the light that is added is drawn, as the tank film does.
    if (wT > 0.003 && uCT.w > 0.5) {
        vec2 qn = (p - uCT.xy) / uCT.z;
        float rn = length(qn);
        if (uLook.x > 0.5 && rn < 1.0) {
            float fr = 1.0 - sqrt(1.0 - rn * rn);
            vec2 uv0 = (p + uView.xy) / uView.zw;
            vec2 off = qn * uCT.z * 0.34 * fr / uView.zw;
            vec3 bg0 = textureLod(uBg, uv0, 0.0).rgb;
            vec3 refr = textureLod(uBg, uv0 - off * 1.35, 0.0).rgb;
            // The reef seen through the bubble, shifted; a darker edge where it bends most.
            vec3 shift = refr - bg0;
            col.rgb += max(shift, 0.0) * (1.0 - col.a) * coverage * wT;
            col.a += max(-(shift.r + shift.g + shift.b) * 0.33, 0.0) * 0.5 * coverage * wT * (1.0 - col.a);
        }
        // Rim and Fresnel: the own bubble must read on a light reef, as the tank film does.
        // Thin and uneven, in the strip's own thin-film colours (the arena edge and the tank film).
        float ang = atan(qn.y, qn.x);
        float uneven = 0.45 + 0.55 * sin(ang * 3.0 + uWall.z) * sin(ang * 5.0 - 1.3 * uWall.z + 1.0);
        float rim = exp(-pow(max(-dT, 0.0) / (0.055 * uCT.z), 2.0)) * uneven;
        float fres = pow(clamp(rn, 0.0, 1.0), 4.0);
        vec2 hl = qn - vec2(-0.42, -0.46);
        float spec = exp(-dot(hl, hl) / 0.012) * 0.3;
        vec3 tint = vec3(0.82, 0.93, 1.0);
        col += vec4(film.rgb * rim * 1.4 + tint * (rim * 0.12 + fres * 0.07 + spec), rim * 0.3 + fres * 0.05 + spec * 0.5)
            * coverage * wT;
    }
    // A soft shadow of the bubble on the reef, with a caustic where the light comes through.
    if (nearBubble) {
        float scale = smoothstep(2.0, 10.0, uCT.z);
        vec2 sq = (p - uCT.xy - vec2(0.2, 0.34) * uCT.z) / uCT.z;
        float outside = 1.0 - clamp(-dT * vPixels + 0.5, 0.0, 1.0);
        float shadow = smoothstep(1.2, 0.5, length(sq * vec2(1.0, 0.85))) * 0.2 * outside * scale;
        vec2 cq = (p - uCT.xy - vec2(0.4, 0.62) * uCT.z) / uCT.z;
        float caustic = exp(-dot(cq, cq) / 0.1) * 0.2 * outside * scale;
        col.a += shadow * (1.0 - col.a);
        col += vec4(vec3(0.92, 0.98, 1.0) * caustic, caustic * 0.4);
    }
    // A brief brightening where the neck snapped.
    if (uSnap.z > 0.0) {
        vec2 sd = p - uSnap.xy;
        float g = exp(-dot(sd, sd) / (uSnap.w * uSnap.w * 0.5)) * uSnap.z;
        col += vec4(vec3(0.9, 0.96, 1.0) * g * 0.55, g * 0.4);
    }

    // The shared wall of the own bubble and arena B: a film seen edge on along the chord where the
    // two circles cross, with the hole that runs out from where it lets go.
    if (uK.z > 0.0) {
        vec2 dv = uCB.xy - uCT.xy;
        float D = length(dv);
        vec2 dir = dv / max(D, 1.0);
        float x0 = (D * D + uCT.z * uCT.z - uCB.z * uCB.z) / (2.0 * max(D, 1.0));
        float hc2 = uCT.z * uCT.z - x0 * x0;
        if (hc2 > 1.0) {
            float hc = sqrt(hc2);
            vec2 m = uCT.xy + dir * x0;
            vec2 pp = vec2(-dir.y, dir.x);
            float alongS = dot(p - m, pp) / hc;
            float along = abs(alongS);
            float across = dot(p - m, dir);
            float wd = max(2.0 / vPixels, 5.0 * uWall.w);
            float band = exp(-across * across / (wd * wd)) * smoothstep(1.0, 0.94, along)
                * smoothstep(uK.w - 0.04, uK.w + 0.04, abs(alongS - uWall.x)) * uK.z * (0.75 + 0.25 * along);
            float rim = exp(-pow((along - 0.97) / 0.05, 2.0)) * exp(-across * across / (wd * wd * 2.5))
                * uK.z * (1.0 - smoothstep(0.0, 0.25, uK.w));
            float a = clamp(band * 0.30 + rim * 0.22, 0.0, 1.0) * step(0.0, -s);
            col = col * (1.0 - a) + vec4(0.88, 0.95, 0.98, 1.0) * a;
        }
    }
    finalColor = col * uBands.w;
}`;

/** One quad per tiny bubble: its corner in layer pixels, and its centre, radius and alpha. */
export const TINY_VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
in vec4 aCircle;
out vec2 vLocal;
out vec4 vCircle;
out float vPixels;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec2 uResolution;
void main() {
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vLocal = aPosition;
    vCircle = aCircle;
    vPixels = length(m[0].xy * uResolution * 0.5);
}`;

/** The same film, in circle mode: the strip by angle and depth from the rim, a soft edge, one glint. */
export const TINY_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vLocal;
in vec4 vCircle;
in float vPixels;
out vec4 finalColor;
uniform sampler2D uStrip;
uniform vec4 uVeil;
void main() {
    vec2 q = vLocal - vCircle.xy;
    float r = vCircle.z;
    float inside = r - length(q);
    float coverage = clamp(inside * vPixels + 0.5, 0.0, 1.0);
    if (coverage <= 0.0) discard;
    float band = max(0.55 * r, 1.0);
    vec4 film = texture(uStrip, vec2(atan(q.y, q.x) * 0.15915494 + 0.5, clamp(inside / band, 0.0, 1.0)));
    vec4 veil = uVeil * coverage;
    vec4 col = film * coverage + veil * (1.0 - film.a * coverage);
    vec2 h = q / r - vec2(-0.32, -0.38);
    float glint = exp(-dot(h, h) / 0.018) * 0.22 * smoothstep(3.0, 8.0, r * vPixels);
    col += vec4(vec3(0.97, 0.99, 1.0) * glint, glint) * coverage;
    // A clear rim, so a droplet left behind reads on the light reef as well as on the dark one.
    float rim = exp(-pow(max(inside, 0.0) / max(0.22 * r, 0.8 / vPixels), 2.0)) * 0.55;
    col += vec4(vec3(0.85, 0.94, 1.0) * rim, rim * 0.8) * coverage;
    finalColor = col * vCircle.w;
}`;
