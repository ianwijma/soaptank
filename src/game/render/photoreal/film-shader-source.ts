// The GLSL of the tank film (route B, docs/photoreal-test-spec.md, package 8): source text only, so
// a test can check it without Pixi. GLSL ES 3.00 (WebGL2).
//
// One instanced quad per bubble, all bubbles of all tanks in one draw call. The bubbles are in a
// float data texture (`film-data.ts`: four texels per bubble); the vertex shader reads its bubble
// by `gl_InstanceID`, so there are no instance attributes and no uniform arrays: the uniform
// vectors are a dozen in the vertex shader (three mat3, the resolution) and two in the fragment
// shader, far under the 224 of WebGL2's minimum (iPhone).
//
// Target look: the lab's L1 picture (removed from the repo), the "Soap film" (decision 214),
// composed as the lab's "layer" mode: what is under the film (the gun, the reef) stays visible and
// the film only adds a faint tint, an uneven soft rim, two soft curved window glints, a slow
// thin-film sheen over the body and a lens.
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
flat out vec4 vS;
flat out vec4 vQ;
void main() {
    int id = gl_InstanceID;
    vec4 a = texelFetch(uData, ivec2(0, id), 0);
    vec4 sh = texelFetch(uData, ivec2(4, id), 0);
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    // Device pixels per layer unit: the edge lines and highlights are drawn in pixels.
    float pxu = max(length(m[0].xy * uResolution * 0.5), 1e-3);
    // The quad reaches a pixel and a half past the circle, for the soft edge, and past the oval's
    // long side (a dent only takes away).
    vec2 pos = a.xy + aPosition * (a.z * (1.0 + length(sh.xy)) + 1.5 / pxu);
    gl_Position = vec4((m * vec3(pos, 1.0)).xy, 0.0, 1.0);
    vP = pos;
    vPix = pxu;
    vId = float(id);
    vA = a;
    vB = texelFetch(uData, ivec2(1, id), 0);
    vN0 = texelFetch(uData, ivec2(2, id), 0);
    vN1 = texelFetch(uData, ivec2(3, id), 0);
    vS = sh;
    // The pop (package 6): stretch, tear progress, tear angle in the layer.
    vQ = texelFetch(uData, ivec2(5, id), 0);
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
flat in vec4 vS;
flat in vec4 vQ;
out vec4 finalColor;
uniform sampler2D uData;
uniform sampler2D uBg;
uniform vec4 uView;
uniform vec4 uLook;

// The edge of a bubble in the direction of e (the point seen from its centre, length len): the
// radius R with the wobble's oval (sh.xy: R (1 + x cos 2t + y sin 2t)) and one dent (sh.z its
// angle in the layer, sh.w its param: positive a hit's depth, a smooth pit on that side; negative
// the wall's flat cut at k = -sh.w of the radius). The bubble and each of its neighbours call this
// with their own numbers, so the shared wall between two follows the dented edges.
float edgeR(vec2 e, float len, float R, vec4 sh) {
    vec2 u = e / max(len, 1e-4);
    float r = R * (1.0 + sh.x * (u.x * u.x - u.y * u.y) + sh.y * 2.0 * u.x * u.y);
    if (sh.w != 0.0) {
        float c = dot(u, vec2(cos(sh.z), sin(sh.z)));
        if (sh.w > 0.0) r *= 1.0 - sh.w * smoothstep(0.25, 0.95, c);
        else r *= min(1.0, -sh.w / max(c, -sh.w));
    }
    return r;
}

// A popping bubble gives up its ownership as the tear crosses it (t = tear progress 0..1), so the
// walls of its neighbours slide into their new shape instead of jumping when it is gone.
float ownK(float t) { return 1.0 - 0.8 * t * t * (3.0 - 2.0 * t); }

// Light blue for the player (decision 211), warm pink for enemies, bright green for the piñata
// (tint 2, decisions 240 and 242); the deeper tone is the rim's.
vec3 teamLight(float t) {
    return mix(mix(vec3(0.50, 0.74, 1.00), vec3(1.00, 0.46, 0.74), min(t, 1.0)), vec3(0.45, 1.00, 0.28), step(1.5, t));
}
vec3 teamDeep(float t) {
    return mix(mix(vec3(0.16, 0.48, 0.95), vec3(0.90, 0.26, 0.60), min(t, 1.0)), vec3(0.12, 0.80, 0.10), step(1.5, t));
}
vec3 interference(float thickness, float c) {
    // 2 pi * 1.33 over the red, green and blue wavelengths in nm, as one vector.
    vec3 s = sin(vec3(0.012857, 0.015709, 0.018571) * thickness * c);
    return s * s;
}
// A soft curved glint on the sphere: a band round the centre at angle a0 (half width hw radians
// at most), at radius r0 (share of R), brightest in its middle. Its length along the rim is capped
// at about 16 px and its thickness lies between 1.3 and 3.2 px, so it never smears.
float glint(float ang, float rn, float Rp, float a0, float hw, float r0, float th) {
    float da = abs(mod(ang - a0 + 3.14159265, 6.2831853) - 3.14159265);
    float span = min(hw, 16.0 / max(r0 * Rp, 1.0));
    float u = clamp(da / span, 0.0, 1.0);
    float along = (1.0 - u * u) * (1.0 - u * u);
    float w = clamp(th * Rp, 1.3, 3.2);
    float dr = (rn - r0) * Rp / w;
    return along * exp(-dr * dr);
}

// PROTOTYPE: status markings (two options, not decided). q: the point in the bubble (-1..1, y down),
// Rp: the bubble's radius in device pixels, seed per bubble, t seconds. Each returns a premultiplied
// colour with its alpha, drawn over the film.
vec4 over(vec4 under, vec3 c, float a) { return vec4(c * a + under.rgb * (1.0 - a), a + under.a * (1.0 - a)); }
float aa(float d, float Rp) { return clamp(0.5 - d * Rp, 0.0, 1.0); }

// A, "coloured film": green mould patches / a violet syrup filling the lower half.
vec4 markA(vec2 q, float rn, float Rp, float seed, float t, float inf, float stk) {
    vec4 o = vec4(0.0);
    // The outer band stays the film's own, so the side colour is still read.
    float inner = 1.0 - smoothstep(0.66, 0.84, rn);
    if (stk > 0.5) {
        float level = q.y + 0.02 - 0.09 * sin(q.x * 4.2 + seed * 19.0 + t * 1.3);
        float fill = clamp(level * Rp + 0.5, 0.0, 1.0);
        o = over(o, vec3(0.47, 0.30, 0.96), (0.16 + 0.60 * fill) * inner);
        o = over(o, vec3(0.93, 0.90, 1.00), exp(-pow(level * Rp / 1.3, 2.0)) * 0.95 * inner);
    }
    if (inf > 0.5) {
        float s = seed * 40.0;
        // Marbled: stripes bent by two slow waves.
        vec2 w = q + 0.30 * vec2(sin(q.y * 4.7 + s + t * 0.4), sin(q.x * 5.3 + s * 1.7 - t * 0.3));
        float n = sin((w.x + w.y * 0.7) * 7.5 + s) + 0.5 * sin((w.y - w.x * 0.5) * 6.0 + s * 2.3);
        float vein = smoothstep(0.15, 0.75, n);
        o = over(o, vec3(0.50, 0.95, 0.10), 0.40 * inner);
        o = over(o, vec3(0.12, 0.45, 0.02), vein * 0.74 * inner);
    }
    return o;
}

// B, "germs and goo": spiky germs swimming inside / honey poured over the top, dripping down.
vec4 markB(vec2 q, float Rp, float seed, float t, float inf, float stk) {
    vec4 o = vec4(0.0);
    if (stk > 0.5) {
        // The pooled cap, then three drips: a neck (a capsule) with a round drop at its end.
        float d = q.y - (-0.36 + 0.10 * sin(q.x * 5.0 + seed * 13.0));
        for (int i = 0; i < 3; i++) {
            float fi = float(i);
            float x = (fi - 1.0) * 0.44 + 0.10 * sin(seed * 31.0 + fi * 2.4);
            float len = 0.14 + 0.54 * fract(seed * 7.3 + fi * 0.41);
            vec2 g = q - vec2(x, -0.40);
            float neck = length(g - vec2(0.0, clamp(g.y, 0.0, len))) - 0.12;
            float one = min(neck, length(g - vec2(0.0, len)) - 0.165);
            // A soft join, as a thick liquid has.
            float h = clamp(0.5 + 0.5 * (d - one) / 0.16, 0.0, 1.0);
            d = mix(d, one, h) - 0.16 * h * (1.0 - h);
        }
        d = max(d, length(q) - 0.91);
        float c = aa(d, Rp);
        float edge = c * (1.0 - aa(d + 1.6 / Rp, Rp));
        o = over(o, vec3(1.00, 0.63, 0.04), c * 0.90);
        o = over(o, vec3(0.45, 0.22, 0.00), edge * 0.85);
        float shine = exp(-pow((length(q) - 0.74) * Rp / 1.6, 2.0)) * smoothstep(0.1, 0.8, -q.y - 0.3 * q.x);
        o = over(o, vec3(1.00, 0.97, 0.75), shine * c * 0.9);
    }
    if (inf > 0.5) {
        // Germs: a round body with knobs on short stalks (the virus shape).
        int germs = Rp < 26.0 ? 1 : (Rp < 60.0 ? 2 : 3);
        float gr = Rp < 26.0 ? 0.56 : (Rp < 60.0 ? 0.40 : 0.32);
        for (int i = 0; i < 3; i++) {
            if (i >= germs) break;
            float fi = float(i);
            float a = seed * 6.28 + fi * 6.28 / float(germs) + t * 0.35;
            vec2 g = q - vec2(cos(a), sin(a)) * (germs == 1 ? 0.14 : 0.45);
            float sect = 6.2832 / 7.0;
            float ang = mod(atan(g.y, g.x) + t * 0.5 + seed * 9.0, sect) - 0.5 * sect;
            vec2 p = length(g) * vec2(cos(ang), sin(ang));
            float d = length(g) - gr * 0.62;
            d = min(d, length(p - vec2(gr * 0.98, 0.0)) - gr * 0.19);
            d = min(d, max(abs(p.y) - gr * 0.08, p.x - gr * 0.98));
            o = over(o, vec3(0.02, 0.18, 0.00), aa(d - 1.4 / Rp, Rp));
            o = over(o, vec3(0.50, 0.96, 0.08), aa(d, Rp));
            o = over(o, vec3(0.12, 0.44, 0.02), aa(length(g - gr * vec2(0.22, 0.12)) - gr * 0.17, Rp));
            o = over(o, vec3(0.12, 0.44, 0.02), aa(length(g + gr * vec2(0.20, 0.20)) - gr * 0.12, Rp));
        }
    }
    return o;
}

void main() {
    vec2 P = vP;
    vec2 d = P - vA.xy;
    float len = length(d);
    // The bubble's edge in this direction: its radius with the wobble and the dent in it.
    float R = edgeR(d, len, vA.z, vS);
    float Ro = R * ownK(vQ.y);
    float p1 = len * len - Ro * Ro;

    // Ownership: where bubbles of one tank overlap, the one with the smallest power distance
    // (to its dented edge) draws the pixel (ties: the smaller index), so nothing is drawn twice.
    // p2 and p3 are the next two, which give the shared wall and the junction.
    float p2 = 1e9, p3 = 1e9;
    vec2 c2 = vec2(0.0), c3 = vec2(0.0);
    float R2 = 1.0, R3 = 1.0;
    for (int k = 0; k < 8; k++) {
        float nf = k < 4 ? vN0[k] : vN1[k - 4];
        if (nf < 0.0) break;
        vec4 nb = texelFetch(uData, ivec2(0, int(nf)), 0);
        vec2 e = P - nb.xy;
        float el = length(e);
        float Rj = edgeR(e, el, nb.z, texelFetch(uData, ivec2(4, int(nf)), 0))
                 * ownK(texelFetch(uData, ivec2(5, int(nf)), 0).y);
        float pj = el * el - Rj * Rj;
        if (pj < p1 || (pj == p1 && nf < vId)) discard;
        if (pj < p2) { p3 = p2; c3 = c2; R3 = R2; p2 = pj; c2 = nb.xy; R2 = Rj; }
        else if (pj < p3) { p3 = pj; c3 = nb.xy; R3 = Rj; }
    }

    float pxu = vPix;
    float cov = clamp(0.5 - (len - R) * pxu, 0.0, 1.0);
    if (cov <= 0.0) discard;

    // The pop (package 6, decision 255). vQ.x: the film swells and thins (its rim brightens and its
    // colours shift). vQ.y: a hole opened on the rim at angle vQ.z and grows until it has crossed the
    // whole bubble; the film that is left is cut by the hole's edge, which curls up bright.
    float popS = vQ.x;
    float curl = 0.0;
    float bead = 0.0;
    float flash = 0.0;
    if (vQ.y > 0.0) {
        vec2 h0 = vA.xy + vec2(cos(vQ.z), sin(vQ.z)) * R * 0.96;
        float hr = vQ.y * R * 2.1;
        float hd = length(P - h0) - hr;
        cov *= smoothstep(-0.7 / pxu, 0.7 / pxu, hd);
        if (cov <= 0.0) discard;
        // The torn edge: a thin curled lip (coloured below by the film's own interference) with small
        // liquid beads strung along it, about 7 px apart, that are about to leave as droplets.
        float edgeD = max(hd, 0.0) * pxu;
        float ew = 1.4 + 0.035 * R * pxu;
        curl = exp(-pow(edgeD / ew, 2.0)) * (1.0 - 0.35 * vQ.y);
        // A short flash of the film's colour where it tears: strongest while the hole is small.
        flash = exp(-pow(edgeD / (5.0 + 0.1 * R * pxu), 2.0)) * pow(1.0 - vQ.y, 2.0);
        float circ = 6.2832 * max(hr, 1e-3) * pxu;
        float nb = max(floor(circ / 7.0), 3.0);
        float cell = fract(atan(P.y - h0.y, P.x - h0.x) / 6.2832 * nb + vB.x * 7.0);
        float along = (cell - 0.5) * circ / nb;
        bead = exp(-(pow(along / 1.5, 2.0) + pow((edgeD - 1.8) / 1.5, 2.0))) * (1.0 - 0.5 * vQ.y);
        bead = exp(-(pow(along / 2.3, 2.0) + pow((edgeD - 2.4) / 2.2, 2.0))) * (1.0 - 0.4 * vQ.y);
    }

    float L =clamp(uLook.x, 0.0, 1.0);
    float deepK = 1.0 - L;
    // Deep water: cooler tones, dimmer rims and highlights, but a faint cold rim so the film reads.
    vec3 cold = vec3(0.45, 0.64, 0.95);
    // The team keeps its warmth at depth (pink stays pink): the player cools more than the enemy.
    // tn: 0 the player, 1 an enemy or the piñata (both keep their warmth); pk: 1 only for the piñata.
    float tn = min(vA.w, 1.0);
    float pk = step(1.5, vA.w);
    float coolK = deepK * mix(0.35, 0.0, tn);
    vec3 tc = mix(teamLight(vA.w), cold, coolK);
    vec3 deep = mix(teamDeep(vA.w), cold * 0.55, coolK);
    // Polish 3: the rim light and highlights stay strong in the deep (they were dimmed to 45% and 75%).
    float hlK = mix(0.75, 1.0, L);
    float rimK = mix(1.0, 1.0, L);
    // The own bubble (tint 0) stays easy to find in deep water: a colder, stronger rim and a
    // brighter lit edge that grow with the depth. Not the body tint, not the window highlights.
    float lift = deepK * (1.0 - tn);
    deep *= 1.0 + 0.7 * lift;
    float edgeK = mix(hlK, 1.0, 0.85 * lift);

    float rn = min(len / R, 0.999);
    vec2 q = d / R;
    float nz = sqrt(1.0 - rn * rn);
    float fr = 1.0 - nz;
    float Rp = R * pxu;

    // The body veil: faint in the middle (about 3.5%), growing softly towards the rim.
    // Enemies (vA.w = 1) are warm pink at every depth (decision 211): a little more tint in the
    // middle and at the rim than the player's, whose middle stays as faint as before.
    // The piñata's green film is the strongest: a clearly green body, not only a tinted rim.
    float va = (0.035 * (1.0 + 2.8 * tn + 3.0 * pk) + 0.27 * fr * fr * (1.0 + 0.5 * tn + 0.6 * pk)) * mix(1.2, 1.0, L);
    // The rim: a soft gradient over the outer part of the radius, the deeper team colour. Uneven:
    // wider and stronger on the lit side (top left), thin and darker on the far side, with a slow
    // wobble round the bubble that is its own per bubble.
    vec2 n = q / max(rn, 1e-3);
    float litD = dot(n, vec2(-0.62, -0.78));
    float litH = litD * 0.5 + 0.5;
    float lit = smoothstep(-0.15, 0.75, litD);
    float wob = 1.0 + 0.22 * sin(atan(n.y, n.x) * 2.0 + vB.x * 6.28 + uLook.y * 0.2);
    float rimW = smoothstep(mix(0.90, 0.78, litH), 1.0, rn);
    float ra = rimW * rimW * 0.24 * rimK * (1.0 + 1.4 * lift + 0.4 * tn + 0.5 * pk) * mix(0.55, 1.25, litH) * wob * (1.0 + 1.6 * popS);
    // A thin edge: bright only on the lit side, a faint dark one on the far side.
    float edge = exp(-pow((1.0 - rn) * Rp / 1.1, 2.0));
    float shade = edge * (1.0 - lit) * 0.26;
    vec3 add = mix(vec3(0.93, 0.97, 1.0), tc, mix(0.25, 0.6, tn)) * edge * lit * 0.60 * edgeK * wob;
    add += mix(vec3(0.30, 0.50, 0.90), mix(vec3(0.95, 0.40, 0.70), vec3(0.40, 1.00, 0.20), pk), tn) * rimW * rimW
         * (0.34 * deepK * (1.0 + 1.2 * lift) + 0.07 * tn);
    // On dark water a pink veil alone reads purple: enemies get a light pink glow in their body.
    add += vec3(1.0, 0.58, 0.80) * (0.04 + 0.12 * fr * fr) * (tn - pk) * deepK;
    // The piñata glows green in its body at every depth (decisions 240 and 242).
    add += vec3(0.50, 1.00, 0.25) * (0.07 + 0.16 * fr * fr) * pk;
    // Thin-film interference over the whole body, weak in the middle and stronger to the rim, with
    // the film thickness drifting slowly. The sheen has no brightness of its own (the mean over the
    // colours is taken off), so the team colour stays the base: pink stays pink.
    float thickness = 300.0 + 70.0 * sin(vB.x * 6.28 + q.x * 2.1 - q.y * 1.3 + uLook.y * 0.25)
                    + 45.0 * sin(q.y * 3.3 + q.x * 1.7 - uLook.y * 0.18 + vB.x * 12.0);
    // A stretched film is thinner: its colours shift and strengthen.
    thickness *= 1.0 - 0.5 * popS;
    vec3 I = interference(thickness, nz);
    vec3 Ic = I - dot(I, vec3(0.333));
    float sheenK = mix(0.6, 1.0, L) * mix(0.55, 1.0, tn) * (1.0 + 1.5 * popS);
    add += Ic * sheenK * (0.045 * smoothstep(0.10, 0.9, rn) + 0.11 * rimW + 0.30 * edge * (0.4 + 0.6 * litH));

    // Two soft window glints that follow the sphere (L1): a curved band in the top left that bends
    // with the rim, a smaller one lower right. Built in sphere coordinates (the angle round the
    // centre and the radius), softened by at least a pixel and a bit, and limited in pixels, so a
    // big bubble does not smear one over its face.
    float ang = atan(n.y, n.x);
    float g1 = glint(ang, rn, Rp, atan(-0.78, -0.62), 0.52, 0.76, 0.060);
    float g2 = glint(ang, rn, Rp, atan(0.74, 0.50), 0.30, 0.74, 0.045);
    float hl = g1 * 0.62 + g2 * 0.34;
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

    // The torn edge curls up bright, with the thin film's colours in it.
    add += (vec3(0.5) + Ic * 3.2) * curl * 0.9 + vec3(0.95, 0.98, 1.0) * bead * 1.1 + (vec3(0.35) + Ic * 2.4) * flash * 0.55;
    float A = 1.0 - (1.0 - va) * (1.0 - ra) * (1.0 - shade);
    A = max(A, max(max(curl * 0.7, bead * 0.9), flash * 0.4));
    vec3 rgb = tc * va + deep * ra * (1.0 - va) + add + (refr - bg0) * (1.0 - A);
    // PROTOTYPE: uLook.w is the marking option (0 none, 1 A, 2 B), vB.z the statuses.
    if (uLook.w > 0.5 && vB.z > 0.5) {
        float inf = step(0.5, mod(vB.z, 2.0));
        float stk = step(1.5, vB.z);
        vec4 mk = uLook.w < 1.5 ? markA(q, rn, Rp, vB.x, uLook.y, inf, stk)
                                : markB(q, Rp, vB.x, uLook.y, inf, stk);
        float dim = mix(0.82, 1.0, L);
        rgb = rgb * (1.0 - mk.a) + mk.rgb * dim + vec3(0.9) * hl * hlK * mk.a * 0.6;
        A = mk.a + A * (1.0 - mk.a);
    }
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
