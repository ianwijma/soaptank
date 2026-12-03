import { Geometry, GlProgram, Mesh, Shader } from 'pixi.js';

/** The field disc's side in stage pixels, and its radius. */
export const FIELD_DISC_SIDE = 860;
const FIELD_DISC_RADIUS = 423.75;

// The disc is worked out per pixel instead of drawn from a picture, so it is sharp at any scale and
// holds no memory. `vPixels` is how many target pixels the disc's radius covers: it gives the
// one-pixel soft edge without shader derivatives. A field is never rotated.
//
// The fragment shader works in radiuses, not stage pixels: some GPUs have only mediump floats there,
// which are sure to reach no further than 16384, and `length` squares what it is given.
const vertex = `
in vec2 aPosition;
out vec2 vPosition;
out vec4 vTint;
out float vPixels;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uWorldColorAlpha;
uniform vec4 uColor;
uniform vec2 uResolution;
void main() {
    mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vPosition = aPosition / ${FIELD_DISC_RADIUS};
    vPixels = length(m[0].xy * uResolution * 0.5) * ${FIELD_DISC_RADIUS};
    vTint = uColor * uWorldColorAlpha;
}`;

// Positions are radiuses from the centre (the largest, in the square's corner, is 1.44). The base is a top-to-bottom gradient from #0ba5b5 to
// #084366 over the 860 pixel square; the rim a radial one from radius 400 to 424, with stops
// (180,245,255, 0), (180,245,255, .07) at 0.8 and (210,250,255, .45), laid over the base with the
// same edge coverage, as filling one canvas path twice does.
const fragment = `
in vec2 vPosition;
in vec4 vTint;
in float vPixels;
out vec4 finalColor;
void main() {
    float radius = length(vPosition);
    float coverage = clamp((1.0 - radius) * vPixels + 0.5, 0.0, 1.0);
    vec3 base = mix(
        vec3(11.0, 165.0, 181.0),
        vec3(8.0, 67.0, 102.0),
        clamp(vPosition.y * ${FIELD_DISC_RADIUS / FIELD_DISC_SIDE} + 0.5, 0.0, 1.0)) / 255.0;
    float t = clamp(
        (radius - ${400 / FIELD_DISC_RADIUS}) * ${FIELD_DISC_RADIUS / 24}, 0.0, 1.0);
    float outer = clamp((t - 0.8) / 0.2, 0.0, 1.0);
    vec3 rim = mix(vec3(180.0, 245.0, 255.0), vec3(210.0, 250.0, 255.0), outer) / 255.0;
    float rimAlpha = mix(min(t / 0.8, 1.0) * 0.07, 0.45, outer) * coverage;
    finalColor = vec4(
        rim * rimAlpha + base * coverage * (1.0 - rimAlpha),
        rimAlpha + coverage * (1.0 - rimAlpha)) * vTint;
}`;

export type FieldDiscMesh = Mesh<Geometry, Shader>;

/** The field's blue disc with its bright rim. One per renderer; every field gets a mesh of it,
 * centred on the mesh's position. */
export class FieldDisc {
  private geometry: Geometry;
  private shader: Shader;
  constructor() {
    const h = FIELD_DISC_SIDE / 2;
    this.geometry = new Geometry({
      attributes: { aPosition: [-h, -h, h, -h, h, h, -h, h] },
      indexBuffer: [0, 1, 2, 0, 2, 3],
    });
    this.shader = new Shader({
      glProgram: GlProgram.from({
        vertex,
        fragment,
        name: 'field-disc',
        preferredFragmentPrecision: 'highp',
      }),
      resources: {},
    });
  }
  mesh(): FieldDiscMesh {
    return new Mesh({ geometry: this.geometry, shader: this.shader });
  }
  destroy() {
    this.geometry.destroy(true);
    this.shader.destroy();
  }
}
