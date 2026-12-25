// Draws what a pop throws (package 6): `PopShaderLayer` draws the droplets and tiny bubbles live,
// one instanced draw call (`pop-shader-source.ts`), and the loose gun of a seeker carrier through
// `drawLoose`, the one place that knows how a loose gun looks. The numbers come from
// `pop-droplets.ts`; nothing here reads the rules.

import {
  BufferImageSource,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  type TextureSource,
} from 'pixi.js';
import { barrelHeading } from './collars';
import {
  MAX_FX,
  looseAlpha,
  looseJitter,
  looseSink,
  type LooseGun,
  type PopFx,
} from './pop-droplets';
import { POP_FRAGMENT, POP_VERTEX } from './pop-shader-source';

/** What the layer needs of the live guns: `GunLive.drawLooseGun` (`gun-live.ts`). */
export interface LooseDrawer {
  drawLooseGun(
    partType: number,
    x: number,
    y: number,
    radius: number,
    angle: number,
    sink: number,
    alpha: number,
    side?: number,
  ): boolean;
}

/**
 * A gun that fell loose: it keeps the part's angle, sinks (a little smaller, darker, then faded),
 * and turns slowly while it drifts (`pop-droplets.ts` moves it). It is the gun layer's model; while
 * that is not in, nothing is drawn (no stand-in). Called between the film's begin and end.
 */
export function drawLoose(g: LooseGun, live: LooseDrawer | null) {
  const sink = looseSink(g.age),
    alpha = looseAlpha(g.age),
    heading = g.heading + barrelHeading(g.type),
    // It blurs as it sinks: a small shake of its place stands in for a blur.
    jx = looseJitter(g.age),
    jy = looseJitter(g.age + 1.3);
  live?.drawLooseGun(g.type, g.x + jx, g.y + jy, g.gunR ?? g.r, heading, sink, alpha, g.side);
}

/** The droplets and tiny bubbles in one instanced draw call. */
export class PopShaderLayer {
  readonly root = new Container();
  private readonly data = new Float32Array(MAX_FX * 8);
  private readonly source = new BufferImageSource({
    resource: this.data,
    width: 2,
    height: MAX_FX,
    format: 'rgba32float',
    alphaMode: 'no-premultiply-alpha',
    scaleMode: 'nearest',
    autoGenerateMipmaps: false,
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
  });
  private readonly geometry = new Geometry({
    attributes: { aPosition: [-1, -1, 1, -1, 1, 1, -1, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3],
  });
  private readonly shader = new Shader({
    glProgram: GlProgram.from({
      vertex: POP_VERTEX,
      fragment: POP_FRAGMENT,
      name: 'photoreal-pop',
      preferredVertexPrecision: 'highp',
      preferredFragmentPrecision: 'highp',
    }),
    resources: {
      uData: this.source as TextureSource,
      popUniforms: { uLook: { value: new Float32Array([1, 0, 0, 0]), type: 'vec4<f32>' } },
    },
  });
  private readonly mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
  private destroyed = false;

  constructor() {
    this.mesh.visible = false;
    this.root.addChild(this.mesh);
  }

  /** The graphics memory of the data texture, in bytes. */
  get dataBytes() {
    return MAX_FX * 2 * 16;
  }

  /** Once per draw, after the tanks: puts the particles of `fx` into the texture and draws the guns. */
  end(fx: PopFx, light: number, live: LooseDrawer | null) {
    let n = 0;
    const d = this.data;
    for (let i = 0; i < MAX_FX; i++) {
      if (fx.life[i]! <= 0 || fx.wait[i]! > 0) continue;
      const o = n * 8;
      d[o] = fx.x[i]!;
      d[o + 1] = fx.y[i]!;
      d[o + 2] = fx.r[i]!;
      d[o + 3] = fx.alphaOf(i);
      d[o + 4] = fx.kind[i]!;
      d[o + 5] = fx.seed[i]!;
      d[o + 6] = fx.tint[i]!;
      d[o + 7] = 0;
      n++;
    }
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.geometry.instanceCount = n;
      (this.shader.resources.popUniforms.uniforms.uLook as Float32Array)[0] = light;
      this.shader.resources.popUniforms.update();
      this.source.update();
    }
    for (const g of fx.loose) drawLoose(g, live);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.root.destroy({ children: true });
    this.shader.destroy();
    this.geometry.destroy(true);
    this.source.destroy();
  }
}
