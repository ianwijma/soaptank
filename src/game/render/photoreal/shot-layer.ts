// Draws the steel tracers (decision 205) on Pixi's own WebGL2 context: the wake of the shots and
// their bodies, two instanced draws per frame, numbers in float textures (`shot-shader-source.ts`),
// and the special shots of decision 206 as a third (`special-shader-source.ts`).
// The batch (`shot-pack.ts`) holds the numbers; this class only uploads and draws them. The root
// sits in the renderer's shot layer, so the shots lie over the film and the tanks.

import {
  BufferImageSource,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  type TextureSource,
} from 'pixi.js';
import {
  MAX_SHOTS,
  MAX_WAKE,
  ShotBatch,
  type ShotInput,
  type ShotMoved,
  type ShotPlace,
  type SpecialExtras,
} from './shot-pack';
import { SHOT_FRAGMENT, SHOT_VERTEX, WAKE_FRAGMENT, WAKE_VERTEX } from './shot-shader-source';
import { MAX_SPECIAL } from './special-pack';
import { SPECIAL_FRAGMENT, SPECIAL_VERTEX } from './special-shader-source';

/** One instanced quad mesh over a float data texture of `texels` columns and `rows` rows. */
class InstancedPart {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly source: BufferImageSource;
  private readonly geometry = new Geometry({
    attributes: { aPosition: [-1, -1, 1, -1, 1, 1, -1, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  private readonly shader: Shader;

  constructor(
    data: Float32Array,
    texels: number,
    rows: number,
    vertex: string,
    fragment: string,
    name: string,
    /** Set when the fragment shader reads `uFrame` (the frames drawn so far). */
    private readonly framed = false,
  ) {
    this.source = new BufferImageSource({
      resource: data,
      width: texels,
      height: rows,
      format: 'rgba32float',
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'nearest',
      autoGenerateMipmaps: false,
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });
    this.shader = new Shader({
      glProgram: GlProgram.from({
        vertex,
        fragment,
        name,
        preferredVertexPrecision: 'highp',
        preferredFragmentPrecision: 'highp',
      }),
      resources: {
        uData: this.source as TextureSource,
        shotUniforms: {
          uLook: { value: new Float32Array([1, 0, 0, 0]), type: 'vec4<f32>' },
          ...(framed ? { uFrame: { value: 0, type: 'f32' as const } } : {}),
        },
      },
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
    this.mesh.visible = false;
  }

  /** Shows `count` instances with this depth light; hides the mesh when there are none. */
  show(count: number, light: number, frame = 0) {
    this.mesh.visible = count > 0;
    if (count <= 0) return;
    this.geometry.instanceCount = count;
    (this.shader.resources.shotUniforms.uniforms.uLook as Float32Array)[0] = light;
    if (this.framed) this.shader.resources.shotUniforms.uniforms.uFrame = frame;
    this.shader.resources.shotUniforms.update();
    this.source.update();
  }

  destroy() {
    this.shader.destroy();
    this.geometry.destroy(true);
    this.source.destroy();
  }
}

export class ShotLayer {
  readonly root = new Container();
  private readonly batch = new ShotBatch();
  private readonly wake = new InstancedPart(
    this.batch.wake,
    1,
    MAX_WAKE,
    WAKE_VERTEX,
    WAKE_FRAGMENT,
    'photoreal-wake',
  );
  private readonly bodies = new InstancedPart(
    this.batch.body,
    2,
    MAX_SHOTS,
    SHOT_VERTEX,
    SHOT_FRAGMENT,
    'photoreal-shots',
  );
  /** The special shots (decision 206): steel and glass objects, beams and tethers. */
  private readonly specials = new InstancedPart(
    this.batch.special.data,
    3,
    MAX_SPECIAL,
    SPECIAL_VERTEX,
    SPECIAL_FRAGMENT,
    'photoreal-specials',
    true,
  );
  private destroyed = false;

  constructor() {
    // The wake lies under the bodies, the special objects over both.
    this.root.addChild(this.wake.mesh, this.bodies.mesh, this.specials.mesh);
  }

  /** The graphics memory of the three data textures, in bytes. */
  get dataBytes() {
    return MAX_SHOTS * 2 * 16 + MAX_WAKE * 16 + MAX_SPECIAL * 3 * 16;
  }

  begin() {
    this.batch.begin();
  }

  /**
   * True when the layer took the shot; false means the renderer draws it as before. `extras` is a
   * turret's tether target and a whip's samples, in field pixels, for the kinds that need them.
   */
  draw(
    place: ShotPlace,
    b: ShotInput,
    moved: ShotMoved | undefined,
    light: number,
    extras?: SpecialExtras,
  ): boolean {
    return this.batch.add(place, b, moved, light, extras);
  }

  /** Once per draw, after the shots of every field. */
  end() {
    this.batch.end();
    this.wake.show(this.batch.wakes, this.batch.light);
    this.bodies.show(this.batch.bodies, this.batch.light);
    this.specials.show(this.batch.special.count, this.batch.light, this.batch.frame);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.root.destroy({ children: true });
    this.wake.destroy();
    this.bodies.destroy();
    this.specials.destroy();
    this.batch.clear();
  }
}
