import { Geometry, GlProgram, Mesh, Shader } from 'pixi.js';
import { FOAM_FRAGMENT, foamLists, foamUnit } from '../kit/foam-glsl';
import { KIT_LOOKS } from '../kit/tones';
import { FOAM_MOST, type ShownFoam } from '../menu-foam';

/** Room round the lump for the liquid at its edge, CSS pixels. */
const EDGE = 8;

const VERTEX = `#version 300 es
in vec2 aPosition; out vec2 at;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform vec4 uBox;
void main() {
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.)).xy, 0., 1.);
  at = uBox.xy + aPosition * uBox.zw;
}`;

/** Draws the foam as one mesh, for a stage with `scale` CSS pixels to its unit. */
export class MenuFoamView {
  private readonly geometry = new Geometry({
    attributes: { aPosition: [0, 0, 1, 0, 1, 1, 0, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  private readonly cells = new Float32Array(FOAM_MOST * 4);
  private readonly kinds = new Float32Array(FOAM_MOST * 4);
  private readonly shader = new Shader({
    glProgram: GlProgram.from({
      vertex: VERTEX,
      fragment: FOAM_FRAGMENT,
      name: 'menu-foam',
      preferredVertexPrecision: 'highp',
      preferredFragmentPrecision: 'highp',
    }),
    resources: {
      foamUniforms: {
        uBox: { value: new Float32Array(4), type: 'vec4<f32>' },
        uCells: { value: this.cells, type: 'vec4<f32>', size: FOAM_MOST },
        uKinds: { value: this.kinds, type: 'vec4<f32>', size: FOAM_MOST },
        uPale: { value: new Float32Array(KIT_LOOKS.smoked.water.edge), type: 'vec3<f32>' },
        uUnit: { value: 1, type: 'f32' },
        uTime: { value: 0, type: 'f32' },
        uAlpha: { value: 1, type: 'f32' },
      },
    },
  });
  readonly root = new Mesh({ geometry: this.geometry, shader: this.shader });

  /** `unit`: how thick its lines are (device pixels); left out, as the lump's own size asks. */
  update(
    shown: Omit<ShownFoam, 'loose' | 'left'> | null,
    scale: number,
    pixelRatio: number,
    seconds: number,
    unit?: number,
  ) {
    this.root.visible = false;
    if (!shown || shown.alpha <= 0) return;
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const cell of shown.foam.cells) {
      const x = shown.x + cell.x,
        y = shown.y + cell.y,
        { r } = cell;
      if (r * pixelRatio < 1) continue;
      left = Math.min(left, x - r - EDGE);
      top = Math.min(top, y - r - EDGE);
      right = Math.max(right, x + r + EDGE);
      bottom = Math.max(bottom, y + r + EDGE);
    }
    if (right <= left) return;
    foamLists(shown.foam, shown.x, shown.y, pixelRatio, this.cells, this.kinds);
    this.root.visible = true;
    this.root.position.set(left / scale, top / scale);
    this.root.scale.set((right - left) / scale, (bottom - top) / scale);
    const group = this.shader.resources.foamUniforms,
      { uniforms } = group;
    (uniforms.uBox as Float32Array).set(
      [left, top, right - left, bottom - top].map((n) => n * pixelRatio),
    );
    uniforms.uUnit = unit ?? foamUnit(shown.foam, pixelRatio);
    uniforms.uTime = seconds;
    uniforms.uAlpha = Math.min(1, shown.alpha);
    group.update();
  }
  destroy() {
    this.root.destroy();
    this.geometry.destroy(true);
    this.shader.destroy();
  }
}
