// The solid pass of the picture maker (docs/photoreal-only-spec.md, section 5): a full-size shader pass
// that turns the film's premultiplied light into valid premultiplied pixels, so the maker's canvas
// can be copied straight into a 2D canvas (no readPixels, no PNG). Source text and the pure maths
// of it only, no Pixi: unit tests check the function, the browser spec checks the GLSL against it.

/**
 * The film adds light on top of what is behind it, so its colour can be larger than its alpha, which
 * is not a valid premultiplied pixel: a canvas copy would clip it to white at a low alpha and the rim
 * would turn into a pale ghost. The alpha is raised to the brightest channel instead, so the light
 * and its colour stay.
 *
 * `thicken` (cards and icons): the alpha follows a curve that lifts the faint body and rim, and the
 * colour is deepened a little where the film is thin, so a 24 to 72 px tank reads as a rich
 * soap-film tank on a light card and not as a pale ghost.
 */
export const THICKEN_CURVE = 0.6;
export const THICKEN_GAIN = 1.25;
export const THICKEN_DEEPEN = 0.9;

/** One pixel through the pass: premultiplied 0..1 in, premultiplied 0..1 out. */
export function solidPixel(
  r: number,
  g: number,
  b: number,
  a: number,
  thicken: boolean,
  strength = 1,
): [number, number, number, number] {
  const solid = Math.max(a, r, g, b);
  if (solid <= 0) return [0, 0, 0, 0];
  let alpha = solid,
    sr = r / solid,
    sg = g / solid,
    sb = b / solid;
  if (thicken) {
    const lifted = Math.min(1, Math.pow(alpha, THICKEN_CURVE) * THICKEN_GAIN),
      deepen = 1 - THICKEN_DEEPEN * (lifted - alpha);
    sr *= deepen;
    sg *= deepen;
    sb *= deepen;
    alpha = lifted;
  }
  alpha = Math.min(1, alpha * strength);
  return [sr * alpha, sg * alpha, sb * alpha, alpha];
}

/** The quad covers the picture; `aPosition` is 0..1 and is the picture's own uv. */
export const SOLID_VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
out vec2 vUv;
void main() {
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vUv = aPosition;
}`;

/** The same maths as `solidPixel`. `uSolid.x` is 1 for thicken, `uSolid.y` the strength. */
export const SOLID_FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 finalColor;
uniform sampler2D uTex;
uniform vec4 uSolid;
void main() {
    vec4 c = texture(uTex, vUv);
    float solid = max(c.a, max(c.r, max(c.g, c.b)));
    if (solid <= 0.0) { finalColor = vec4(0.0); return; }
    float alpha = solid;
    vec3 straight = c.rgb / solid;
    if (uSolid.x > 0.5) {
        float lifted = min(1.0, pow(alpha, ${THICKEN_CURVE.toFixed(2)}) * ${THICKEN_GAIN.toFixed(2)});
        float deepen = 1.0 - ${THICKEN_DEEPEN.toFixed(2)} * (lifted - alpha);
        straight *= deepen;
        alpha = lifted;
    }
    alpha = min(1.0, alpha * uSolid.y);
    finalColor = vec4(straight * alpha, alpha);
}`;
