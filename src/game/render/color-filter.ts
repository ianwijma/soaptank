import { Filter, GlProgram } from 'pixi.js';
import type { ColorTransform } from '../assets/color-transform';
import { filterVertex } from './filter-shaders';

/** Bitmap CT: unpremultiply, transform, saturate, then premultiply. Transparent pixels stay empty. */
export class ColorFilter extends Filter {
  constructor(color: ColorTransform) {
    super({
      // Draw at the renderer's resolution, so a filtered symbol is as sharp as an unfiltered one.
      resolution: 'inherit',
      glProgram: GlProgram.from({
        vertex: filterVertex,
        name: 'color-transform',
        preferredFragmentPrecision: 'highp',
        fragment: `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uMult;
uniform vec4 uAdd;
void main() {
    vec4 color = texture(uTexture, vTextureCoord);
    if (color.a > 0.0) {
        color = vec4(color.rgb / color.a, color.a);
        color = clamp(color * uMult + uAdd, 0.0, 1.0);
        color.rgb *= color.a;
    }
    finalColor = color;
}`,
      }),
      resources: {
        colorUniforms: {
          uMult: { value: new Float32Array(color.mult), type: 'vec4<f32>' },
          uAdd: { value: new Float32Array(color.add.map((a) => a / 255)), type: 'vec4<f32>' },
        },
      },
    });
  }
}
