import { Geometry, GlProgram, Mesh, Shader } from 'pixi.js';
import type { Rect } from '../core/hud-layout';
import { KIT_FRAGMENT } from './kit/part-glsl';
import { KIT_LOOKS, type KitLook } from './kit/tones';

const VERTEX = `#version 300 es
in vec2 aPosition; out vec2 at;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform vec2 size;
void main() {
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.)).xy, 0., 1.);
  at = (aPosition - .5) * size;
}`;

/** Room round a part for its bow and its soft edge, HUD units. */
const MARGIN = 10;
const { clear } = KIT_LOOKS;
/**
 * The kit's clear glass on the game's canvas. The page dims and blurs what lies behind a clear panel
 * (`kit.css`); here nothing can be blurred, so the glass itself is darker, as its text needs.
 */
const dimmed = (look: KitLook): KitLook => ({
  ...look,
  inner: [0.05, 0.14, 0.18, 0.56],
  outer: [0.04, 0.13, 0.17, 0.66],
});
export const HUD_GLASS = {
  panel: dimmed(clear.panel),
  /** Fully round ends: what is pressed. */
  button: { ...dimmed(clear.water), corner: undefined },
} as const satisfies Record<string, KitLook>;

/** One part of the UI kit (decision 294), drawn by the game's own renderer. */
export class HudGlass {
  private readonly geometry = new Geometry({
    attributes: { aPosition: [0, 0, 1, 0, 1, 1, 0, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  private readonly shader = new Shader({
    glProgram: GlProgram.from({
      vertex: VERTEX,
      fragment: KIT_FRAGMENT,
      name: 'hud-glass',
      preferredVertexPrecision: 'highp',
      preferredFragmentPrecision: 'highp',
    }),
    resources: {
      partUniforms: {
        size: { value: new Float32Array(2), type: 'vec2<f32>' },
        halfs: { value: new Float32Array(2), type: 'vec2<f32>' },
        bow: { value: new Float32Array(2), type: 'vec2<f32>' },
        corner: { value: 1, type: 'f32' },
        unit: { value: 1, type: 'f32' },
        seed: { value: 0, type: 'f32' },
        lit: { value: 0, type: 'f32' },
        warm: { value: 0, type: 'f32' },
        inner: { value: new Float32Array(4), type: 'vec4<f32>' },
        outer: { value: new Float32Array(4), type: 'vec4<f32>' },
        sunInner: { value: new Float32Array(4), type: 'vec4<f32>' },
        sunOuter: { value: new Float32Array(4), type: 'vec4<f32>' },
        pale: { value: new Float32Array(3), type: 'vec3<f32>' },
        // Nothing lies in it.
        knob: { value: new Float32Array(4), type: 'vec4<f32>' },
        knobKind: { value: new Float32Array(3), type: 'vec3<f32>' },
      },
    },
  });
  readonly root = new Mesh({ geometry: this.geometry, shader: this.shader });
  private key = '';

  /** `seed`: its own place in the uneven edge, so that neighbours differ. */
  constructor(private readonly seed: number) {}

  /**
   * `unit`: stage pixels to a HUD unit (`hudUnit`). `resolution`: canvas pixels to a stage pixel. `lit`:
   * 0 to 1, under the pointer.
   */
  update(
    { x, y, width, height }: Rect,
    look: KitLook,
    corner: number,
    unit: number,
    resolution: number,
    lit = 0,
  ) {
    const margin = MARGIN * unit;
    this.root.position.set(x - margin, y - margin);
    const key = [width, height, look === HUD_GLASS.panel, corner, unit, resolution, lit].join();
    if (key === this.key) return;
    this.key = key;
    const full = { width: width + 2 * margin, height: height + 2 * margin },
      line = unit * resolution,
      group = this.shader.resources.partUniforms,
      { uniforms } = group,
      put = (name: string, values: readonly number[]) =>
        (uniforms[name] as Float32Array).set(values);
    this.root.scale.set(full.width, full.height);
    put('size', [full.width * resolution, full.height * resolution]);
    put('halfs', [(width / 2) * resolution, (height / 2) * resolution]);
    put('bow', [look.bow * line, look.bow * line]);
    put('inner', look.inner);
    put('outer', look.outer);
    put('pale', look.edge);
    uniforms.corner = Math.min(corner, width / 2, height / 2) * resolution;
    uniforms.unit = line;
    uniforms.seed = this.seed;
    uniforms.lit = lit;
    uniforms.warm = look.warm;
    group.update();
  }
  destroy() {
    this.root.destroy();
    this.geometry.destroy(true);
    this.shader.destroy();
  }
}
