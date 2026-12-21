// Draws what a pop throws (package 6): `PopShaderLayer` (route B) draws the droplets and tiny
// bubbles live, one instanced draw call (`pop-shader-source.ts`); `PopSpriteLayer` (route A, the
// fallback) draws them as sprites from the bubble atlas (`drop-*`, `tiny-*`). Both draw the loose
// gun of a seeker carrier through `drawLoose`, the one place that knows how a loose gun looks.
// The numbers come from `pop-droplets.ts`; nothing here reads the rules.

import {
  BufferImageSource,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  Sprite,
  type TextureSource,
} from 'pixi.js';
import { DEWDROP_SIZE_CLASSES, sizeClassFor } from '../dewdrop-atlas';
import { barrelHeading } from './collars';
import type { FilmAtlas } from './film-atlas';
import {
  KIND_TINY,
  MAX_FX,
  looseAlpha,
  looseJitter,
  looseSink,
  type LooseGun,
  type PopFx,
} from './pop-droplets';
import { POP_FRAGMENT, POP_VERTEX } from './pop-shader-source';

/** What the layers need of the live guns: `GunLive.drawLooseGun` (`gun-live.ts`). */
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

/** The loose guns' ring sprites (the fallback while a gun model is not there). */
export class LooseRings {
  readonly root = new Container();
  private readonly pool: Sprite[] = [];
  private used = 0;

  begin() {
    this.used = 0;
  }

  put(
    g: LooseGun,
    heading: number,
    sink: number,
    alpha: number,
    resolution: number,
    jx = 0,
    jy = 0,
  ) {
    const cls = sizeClassFor(g.r * resolution),
      texture = g.rings?.body[cls];
    if (!texture) return;
    let sprite = this.pool[this.used];
    if (!sprite) {
      sprite = new Sprite();
      sprite.anchor.set(0.5);
      this.root.addChild(sprite);
      this.pool[this.used] = sprite;
    }
    this.used++;
    sprite.texture = texture;
    sprite.position.set(g.x + jx, g.y + jy);
    sprite.rotation = heading;
    sprite.scale.set((g.r * (1 - 0.3 * sink)) / DEWDROP_SIZE_CLASSES[cls]!);
    // It sinks: smaller, darker with depth, then gone.
    const dark = Math.round(255 - 150 * sink);
    sprite.tint = (dark << 16) | (Math.round(dark * 0.92) << 8) | Math.min(255, dark + 20);
    sprite.alpha = alpha;
    sprite.visible = true;
  }

  end() {
    for (let i = this.used; i < this.pool.length; i++) this.pool[i]!.visible = false;
  }

  destroy() {
    this.root.destroy({ children: true });
  }
}

/**
 * A gun that fell loose: it keeps the part's angle, sinks (a little smaller, darker, then faded),
 * and turns slowly while it drifts (`pop-droplets.ts` moves it). The gun model of the gun layer when
 * there is one (`drawLooseGun`), else today's gold ring. Called between the film's begin and end.
 */
export function drawLoose(
  g: LooseGun,
  live: LooseDrawer | null,
  rings: LooseRings,
  resolution: number,
) {
  const sink = looseSink(g.age),
    alpha = looseAlpha(g.age),
    heading = g.heading + barrelHeading(g.type),
    // It blurs as it sinks: a small shake of its place stands in for a blur.
    jx = looseJitter(g.age),
    jy = looseJitter(g.age + 1.3);
  if (live?.drawLooseGun(g.type, g.x + jx, g.y + jy, g.gunR ?? g.r, heading, sink, alpha, g.side))
    return;
  rings.put(g, heading, sink, alpha, resolution, jx, jy);
}

/** Route B: the droplets and tiny bubbles in one instanced draw call. */
export class PopShaderLayer {
  readonly root = new Container();
  private readonly looseRings = new LooseRings();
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

  constructor(private readonly resolution: () => number) {
    this.mesh.visible = false;
    this.root.addChild(this.mesh, this.looseRings.root);
  }

  /** The graphics memory of the data texture, in bytes. */
  get dataBytes() {
    return MAX_FX * 2 * 16;
  }

  begin() {
    this.looseRings.begin();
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
    for (const g of fx.loose) drawLoose(g, live, this.looseRings, this.resolution());
    this.looseRings.end();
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

/** Route A: the same droplets and tiny bubbles as sprites of the bubble atlas. */
export class PopSpriteLayer {
  readonly root = new Container();
  private readonly looseRings = new LooseRings();
  private readonly pool: Sprite[] = [];
  private used = 0;

  constructor(private readonly resolution: () => number) {
    this.root.addChild(this.looseRings.root);
  }

  begin() {
    this.looseRings.begin();
  }

  end(fx: PopFx, atlas: FilmAtlas | null, live: LooseDrawer | null) {
    this.used = 0;
    if (atlas) {
      for (let i = 0; i < MAX_FX; i++) {
        if (fx.life[i]! <= 0 || fx.wait[i]! > 0) continue;
        const tiny = fx.kind[i] === KIND_TINY,
          pick = Math.min(Math.floor(fx.seed[i]! * (tiny ? 6 : 4)), tiny ? 5 : 3),
          frame = atlas.frame(`${tiny ? 'tiny' : 'drop'}-${pick}`);
        if (!frame) continue;
        let sprite = this.pool[this.used];
        if (!sprite) {
          sprite = new Sprite();
          sprite.anchor.set(0.5);
          this.root.addChildAt(sprite, 0);
          this.pool[this.used] = sprite;
        }
        this.used++;
        sprite.texture = frame.texture;
        sprite.position.set(fx.x[i]!, fx.y[i]!);
        sprite.scale.set(fx.r[i]! / frame.r);
        sprite.alpha = fx.alphaOf(i);
        sprite.visible = true;
      }
    }
    for (let k = this.used; k < this.pool.length; k++) this.pool[k]!.visible = false;
    for (const g of fx.loose) drawLoose(g, live, this.looseRings, this.resolution());
    this.looseRings.end();
  }

  destroy() {
    this.root.destroy({ children: true });
    this.pool.length = 0;
  }
}
