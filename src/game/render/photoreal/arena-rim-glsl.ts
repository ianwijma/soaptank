// The clear bubble rim of the photoreal arena (decision 230), as GLSL text shared by the arena film
// (`arena-film.ts`) and the pinch-off journey's shader (`journey-shader-source.ts`), so the wall
// does not change look when the journey takes over. Source text only; GLSL ES 3.00.
//
// Three parts, all premultiplied, returned as one colour to lay over the film and veil:
//   1. a thin bright line right at the wall (about 2 px, thin-film tint, uneven along the angle);
//   2. a soap-colour sheen just inside it (magenta, cyan and gold by angle, drifting with time),
//      with a faint cool glow so the rim separates from dark water;
//   3. a soft dark halo just outside (low alpha) so the rim separates from bright sand.
// `rim` carries the animation: x time in frames (0 for steady), y breathing 0..1, z the progress
// of a single travelling shimmer (0 off), w how dark the water is 0..1 (from the field light). The cleared pulse (decision 231) raises the
// line and sheen through y and z.

/** The sheen's width in field units, the halo's, and how far the halo reaches (x its width). */
export const RIM_SHEEN_UNITS = 11;
export const RIM_HALO_UNITS = 8;
export const RIM_HALO_REACH = 3;
/** The caps the widths grow to on a small screen (so the rim stays a few px wide). */
export const RIM_HALO_CAP = 14;

/**
 * The light inside an arena, shared by the same two shaders as the rim, so a crossing never changes it.
 * `arenaVeil`: the faint pale veil, and in dark water a soft cool light over the whole play area, a
 * little stronger in the middle, so the tanks, shots and wall do not get lost; none in shallow water.
 * `share` is how far from the arena's centre, 0 to 1 at the wall; `dark` is `rim.w` below.
 */
export const ARENA_RIM_GLSL = `
vec4 arenaVeil(vec4 veil, float share, float dark) {
    float pool = clamp(dark, 0.0, 1.0) * (0.11 + 0.09 * (1.0 - clamp(share, 0.0, 1.0)));
    return veil + vec4(vec3(0.20, 0.44, 0.70) * pool, pool);
}

vec4 arenaRim(float inside, float ang, float px, float wave, vec4 rim) {
    float cov = clamp(inside * px + 0.5, 0.0, 1.0);
    float uneven = 0.7 + 0.3 * sin(ang * 3.0 + rim.x * 0.011) * sin(ang * 5.0 - rim.x * 0.007 + 1.0);
    // The shimmer: one bright arc that travels once round the rim; the breathing's soft highlight.
    float da = abs(mod(ang - (rim.z * 6.2831853 - 3.14159265) + 3.14159265, 6.2831853) - 3.14159265);
    float arcS = exp(-pow(da / 0.5, 2.0)) * sin(3.14159265 * rim.z);
    float db = abs(mod(ang - rim.x * 0.035 + 3.14159265, 6.2831853) - 3.14159265);
    float arcB = exp(-pow(db / 0.7, 2.0)) * rim.y;
    float dark = clamp(rim.w, 0.0, 1.0);
    float boost = 1.0 + 2.0 * rim.y + 1.6 * arcS + 0.7 * arcB + 1.5 * wave;

    // Soap colours by angle, slowly drifting with time.
    float t = max(inside, 0.0) / max(${RIM_SHEEN_UNITS}.0, min(5.0 / px, 22.0));
    vec3 w = 0.5 + 0.5 * cos(ang * 2.0 + rim.x * 0.012 + t * 3.0 + wave * 2.0 + vec3(0.0, 2.094, 4.188));
    w /= (w.x + w.y + w.z);
    vec3 sheenCol = w.x * vec3(1.0, 0.38, 0.82) + w.y * vec3(0.32, 0.9, 1.0) + w.z * vec3(1.0, 0.82, 0.4);

    // The line: about 2 px across, wider while the pulse is up.
    float sigma = 1.25 * (1.0 + 1.2 * rim.y + 0.5 * arcS);
    float line = exp(-pow(inside * px / sigma, 2.0));
    float lineA = clamp(0.74 * line * uneven * boost * (1.0 + 0.9 * dark), 0.0, 1.0);
    vec3 lineCol = mix(vec3(0.96, 0.985, 1.0), sheenCol, 0.25);

    // The sheen inside the line, fading inward, and a faint cool glow.
    float sheenA = clamp(0.34 * (1.0 + 0.6 * dark) * (1.0 - smoothstep(0.0, 1.0, t)) * cov * uneven * boost, 0.0, 0.8);
    // Wider and stronger in dark water (up to 0.12, 16 units) and at the peak of the breathing (24 units).
    float glow = (0.05 + 0.15 * dark + 0.04 * rim.y) * exp(-max(inside, 0.0) / (10.0 + 12.0 * dark + 14.0 * rim.y)) * cov;
    vec4 rimC = vec4(lineCol * lineA, lineA * 0.9) + vec4(sheenCol * sheenA, sheenA * 0.6)
        + vec4(vec3(0.75, 0.92, 1.0) * glow, glow * 0.6);
    rimC = min(rimC, vec4(1.0));

    // The dark halo just outside the wall.
    float hw = max(${RIM_HALO_UNITS}.0, min(4.0 / px, ${RIM_HALO_CAP}.0));
    float o = max(-inside, 0.0);
    float haloA = 0.32 * exp(-o / hw) * (1.0 - smoothstep(hw * 1.6, hw * ${RIM_HALO_REACH}.0, o)) * (1.0 - cov);
    vec4 halo = vec4(vec3(0.01, 0.04, 0.08) * haloA, haloA);
    return rimC + halo * (1.0 - rimC.a);
}
`;
