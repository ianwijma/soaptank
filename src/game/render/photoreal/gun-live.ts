// The guns of the photoreal test's film layer (docs/photoreal-test-spec.md, package 9). Test-only
// flag `guns=live|sprite|ring` (under `?photoreal=1`): `live` draws the gun as a lit 3D model
// (default, when the shader links), `sprite` as the baked picture with its accent tinted by the
// side (also route A's way), `ring` as today's gold ring. A weapon with no model, or whose load
// failed, keeps the ring. The guns sit under the film (the film's reflection and highlight land on
// top, as for the ring) and the collar sits above.
//
// Live: one instanced draw per model in view (`gun-live-shader-source.ts`), the model's triangles
// sorted back to front once at load (no depth buffer), a flat soft shadow in the same draw, one
// instance per gun. Pixi 8's own WebGL2 context only: no second canvas, no library.

import {
  Buffer,
  BufferImageSource,
  BufferUsage,
  Container,
  Geometry,
  GlProgram,
  ImageSource,
  Mesh,
  Rectangle,
  Shader,
  Sprite,
  Texture,
  type TextureSource,
  type WebGLRenderer,
} from 'pixi.js';
import { photorealBytes, photorealJson, photorealPathOf } from './file-loader';
import type { FilmMatrix, FilmTank } from '../tank-film-hook';
import { renderTimeMs } from '../render-clock';
import { forEachCollar, type GunAnchors } from './collars';
import { fixedGunRadius } from './gun-rest';
import { readGltfMesh, type GltfImage } from './gltf-lite';
import {
  GUN_INSTANCE_FLOATS,
  GUN_MASK_SIZE,
  GUN_VERTEX_FLOATS,
  buildGunGeometry,
  gunPose,
  gunScale,
  type GunPose,
  BASE_BOOST,
} from './gun-geometry';
import type { GunBox } from './picture-request';
import {
  GUN_MANIFEST_FILE,
  GunCache,
  GunModels,
  parseGunManifest,
  type CachedGun,
} from './gun-cache';
import { GUN_FRAGMENT, GUN_VERTEX } from './gun-live-shader-source';

export type GunMode = 'live' | 'sprite' | 'ring';

/** The test flag from the address: `guns=live|sprite|ring`, live when it is missing or invalid. */
export function gunModeFromSearch(search: string): GunMode {
  const value = new URLSearchParams(search).get('guns');
  return value === 'sprite' || value === 'ring' ? value : 'live';
}

/** The most guns of one model drawn at once. */
export const MAX_GUN_INSTANCES = 128;

/** Where the shadow falls, in units of the part's radius (lower right, the light is top left). */
const SHADOW_DX = 0.1;
const SHADOW_DY = 0.14;
/** How far the shadow's soft edge shows past the gun's own, in the same units. */
const SHADOW_BLUR = 0.25;

/** The side colours of the sprite's accent (the shader has its own, in linear light). */
const SIDE_COLOUR = [0x3d86ff, 0xff5fb0] as const;

/** Compiles and links the gun shader once on `gl`, as the driver will, and says whether it works. */
export function gunShaderWorks(gl: WebGL2RenderingContext): { ok: boolean; log: string } {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const vertex = compile(gl.VERTEX_SHADER, GUN_VERTEX),
    fragment = compile(gl.FRAGMENT_SHADER, GUN_FRAGMENT),
    program = gl.createProgram();
  let ok = false,
    log = 'no shader or program could be made';
  if (vertex && fragment && program) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    ok =
      !!gl.getShaderParameter(vertex, gl.COMPILE_STATUS) &&
      !!gl.getShaderParameter(fragment, gl.COMPILE_STATUS) &&
      !!gl.getProgramParameter(program, gl.LINK_STATUS);
    log = ok
      ? ''
      : [gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment), gl.getProgramInfoLog(program)]
          .filter(Boolean)
          .join(' | ');
  }
  if (program) gl.deleteProgram(program);
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  return { ok, log };
}

/** A gun entry of the cache as the layer uses it: collect a frame's instances, then commit. */
interface GunAsset extends CachedGun {
  /** How far the housing reaches, in units (for the fit inside the bubble). */
  readonly bodyRadius: number;
  /** How far the whole gun reaches from its pivot, in units (for the fit inside an icon). */
  readonly extent: GunBox;
  /** Triangles one instance draws. */
  readonly triangles: number;
  /**
   * Uploads the next of its textures to the GPU (one per call, so a new weapon does not cost one
   * frame all of it); true when all are up and the gun may be drawn.
   */
  warm(renderer: WebGLRenderer | null): boolean;
  reset(): void;
  /** `accent` is the model's own accent colour (packed 0xRRGGBB plus one), 0 for the side's. */
  add(pose: GunPose, alpha: number, side: number, accent: number): void;
  commit(light: number): void;
  /** Instances added since `reset`. */
  readonly count: number;
}

const mipSource = (bitmap: ImageBitmap, data: boolean) =>
  new ImageSource({
    resource: bitmap,
    scaleMode: 'linear',
    mipmapFilter: 'linear',
    autoGenerateMipmaps: true,
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
    alphaMode: data ? 'no-premultiply-alpha' : 'premultiply-alpha-on-upload',
  });

/** The graphics memory of a mipmapped RGBA texture, in bytes. */
export const textureBytes = (w: number, h: number) => Math.round(w * h * 4 * (4 / 3));

/** The bytes of a photoreal file, by its address (from the file loader, never from the network here). */
function fetchBytes(url: string): Promise<ArrayBuffer> {
  return photorealBytes(photorealPathOf(url));
}

async function decode(image: GltfImage | undefined, base: string): Promise<ImageBitmap> {
  if (!image) throw new Error('photoreal: the gun file lacks a texture');
  const bytes = image.bytes ?? (image.uri ? await fetchBytes(new URL(image.uri, base).href) : null);
  if (!bytes) throw new Error('photoreal: a texture has no bytes');
  // Maps are numbers, not colours: no colour management, no premultiplying.
  return createImageBitmap(new Blob([bytes as BlobPart], { type: image.mime || 'image/webp' }), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
}

/** One model drawn live: its geometry, its three maps and its footprint, one mesh, one draw. */
class LiveGun implements GunAsset {
  readonly triangles: number;
  readonly bodyRadius: number;
  readonly extent: GunBox;
  readonly bytes: number;
  readonly cpuBytes: number;
  private readonly bitmaps: ImageBitmap[];
  count = 0;
  private readonly instances = new Float32Array(MAX_GUN_INSTANCES * GUN_INSTANCE_FLOATS);
  private readonly instanceBuffer: Buffer;
  private readonly geometry: Geometry;
  private readonly shader: Shader;
  private readonly mesh: Mesh<Geometry, Shader>;
  private readonly sources: TextureSource[];

  constructor(
    private readonly root: Container,
    geometry: ReturnType<typeof buildGunGeometry>,
    bitmaps: { base: ImageBitmap; normal: ImageBitmap; orm: ImageBitmap },
  ) {
    this.triangles = geometry.triangles;
    this.bodyRadius = geometry.bodyRadius;
    this.extent = geometry.extent;
    this.bitmaps = [bitmaps.base, bitmaps.normal, bitmaps.orm];
    // The three decoded maps, and the copy of the geometry the buffers keep.
    this.cpuBytes =
      this.bitmaps.reduce((n, b) => n + b.width * b.height * 4, 0) +
      geometry.vertices.byteLength +
      geometry.indices.byteLength +
      geometry.mask.byteLength;
    const vertices = new Buffer({
      data: geometry.vertices,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    this.instanceBuffer = new Buffer({
      data: this.instances,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const vertexStride = GUN_VERTEX_FLOATS * 4,
      instanceStride = GUN_INSTANCE_FLOATS * 4;
    this.geometry = new Geometry({
      attributes: {
        aPosition: { buffer: vertices, format: 'float32x3', stride: vertexStride, offset: 0 },
        aNormal: { buffer: vertices, format: 'float32x3', stride: vertexStride, offset: 12 },
        aUv: { buffer: vertices, format: 'float32x2', stride: vertexStride, offset: 24 },
        aKind: { buffer: vertices, format: 'float32x2', stride: vertexStride, offset: 32 },
        aI0: {
          buffer: this.instanceBuffer,
          format: 'float32x4',
          stride: instanceStride,
          offset: 0,
          instance: true,
        },
        aI1: {
          buffer: this.instanceBuffer,
          format: 'float32x4',
          stride: instanceStride,
          offset: 16,
          instance: true,
        },
      },
      indexBuffer: geometry.indices,
      instanceCount: 1,
    });
    const mask = new BufferImageSource({
      resource: geometry.mask,
      width: GUN_MASK_SIZE,
      height: GUN_MASK_SIZE,
      format: 'rgba8unorm',
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'linear',
      autoGenerateMipmaps: false,
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });
    this.sources = [
      mipSource(bitmaps.base, false),
      mipSource(bitmaps.normal, true),
      mipSource(bitmaps.orm, true),
      mask,
    ];
    this.bytes =
      geometry.vertices.byteLength +
      geometry.indices.byteLength +
      this.instances.byteLength +
      geometry.mask.byteLength +
      textureBytes(bitmaps.base.width, bitmaps.base.height) +
      textureBytes(bitmaps.normal.width, bitmaps.normal.height) +
      textureBytes(bitmaps.orm.width, bitmaps.orm.height);
    this.shader = new Shader({
      glProgram: GlProgram.from({
        vertex: GUN_VERTEX,
        fragment: GUN_FRAGMENT,
        name: 'photoreal-gun-live',
        preferredVertexPrecision: 'highp',
        preferredFragmentPrecision: 'highp',
      }),
      resources: {
        uBase: this.sources[0]!,
        uNormalMap: this.sources[1]!,
        uOrm: this.sources[2]!,
        uMask: this.sources[3]!,
        gunUniforms: {
          uGun: { value: new Float32Array([1, SHADOW_DX, SHADOW_DY, 0]), type: 'vec4<f32>' },
        },
      },
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
    this.mesh.visible = false;
    root.addChild(this.mesh);
  }

  private warmed = 0;

  warm(renderer: WebGLRenderer | null): boolean {
    if (this.warmed < this.sources.length) {
      const source = this.sources[this.warmed++]!;
      if (renderer) renderer.texture.initSource(source);
    }
    return this.warmed >= this.sources.length;
  }

  reset() {
    this.count = 0;
  }

  add(pose: GunPose, alpha: number, side: number, accent: number) {
    if (this.count >= MAX_GUN_INSTANCES) return;
    const o = this.count++ * GUN_INSTANCE_FLOATS,
      f = this.instances;
    f[o] = pose.x;
    f[o + 1] = pose.y;
    f[o + 2] = pose.scale;
    f[o + 3] = pose.turn;
    f[o + 4] = alpha;
    f[o + 5] = side;
    f[o + 6] = pose.kick;
    f[o + 7] = accent;
  }

  commit(light: number) {
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    this.geometry.instanceCount = this.count;
    this.instanceBuffer.update(this.count * GUN_INSTANCE_FLOATS * 4);
    const group = this.shader.resources.gunUniforms;
    (group.uniforms.uGun as Float32Array)[0] = light;
    group.update();
  }

  destroy() {
    if (this.mesh.parent === this.root) this.root.removeChild(this.mesh);
    this.mesh.destroy();
    this.shader.destroy();
    this.geometry.destroy(true);
    for (const source of this.sources) source.destroy();
    // The decoded maps go now, not at some later collection.
    for (const bitmap of this.bitmaps) bitmap.close?.();
  }
}

/** One model as its baked sprite: the picture and its accent layer, a shadow copy under them. */
class SpriteGun implements GunAsset {
  readonly triangles = 2;
  /** A frame is 2.8 by 2 units, its pivot 1 unit from the left and from the top. */
  readonly extent: GunBox = { minX: -1, maxX: 1.8, minY: -1, maxY: 1 };
  readonly bytes: number;
  count = 0;
  private readonly shadows: Sprite[] = [];
  private readonly bodies: Sprite[] = [];
  private readonly accents: Sprite[] = [];
  private light = 1;

  /**
   * `base` and `accent` are frames of the shared atlas picture (it is the sheet's, not freed with
   * the gun); each has its own anchor (the frame's pivot over its size) and its own pixels per unit
   * (half its height: the accent layer is baked smaller).
   */
  constructor(
    private readonly root: Container,
    readonly bodyRadius: number,
    private readonly base: Texture,
    private readonly accent: Texture,
    private readonly anchors: { base: [number, number]; accent: [number, number] },
    private readonly warmSheet: (renderer: WebGLRenderer | null) => boolean,
  ) {
    // The frames' own pixels; the atlas picture is counted once, by the layer.
    this.bytes = textureBytes(base.width, base.height) + textureBytes(accent.width, accent.height);
  }

  warm(renderer: WebGLRenderer | null): boolean {
    return this.warmSheet(renderer);
  }

  reset() {
    this.count = 0;
  }

  add(pose: GunPose, alpha: number, side: number, accentColour: number) {
    const k = this.count++,
      // A frame's unit is half its height (`pack_guns.py`: the pivot 1 unit from the left and from
      // the top of a frame 2.8 by 2 units).
      scale = pose.scale / (this.base.height / 2),
      accentScale = pose.scale / (this.accent.height / 2),
      back = pose.kick * pose.scale,
      cos = Math.cos(pose.turn),
      sin = Math.sin(pose.turn);
    // Made in drawing order: the shadow, then the picture, then its accent.
    const shadow = (this.shadows[k] ??= this.newSprite(this.base, 0x000000, this.anchors.base)),
      body = (this.bodies[k] ??= this.newSprite(this.base, 0xffffff, this.anchors.base)),
      accent = (this.accents[k] ??= this.newSprite(this.accent, 0xffffff, this.anchors.accent));
    const dim = lightTint(this.light);
    for (const sprite of [shadow, body, accent]) {
      sprite.rotation = pose.turn;
      sprite.scale.set(sprite === accent ? accentScale : scale);
      sprite.position.set(pose.x - cos * back, pose.y - sin * back);
    }
    shadow.position.x += SHADOW_DX * pose.scale;
    shadow.position.y += SHADOW_DY * pose.scale;
    shadow.alpha = 0.3 * alpha;
    body.alpha = accent.alpha = alpha;
    body.tint = dim;
    accent.tint = mulColour(
      accentColour > 0 ? accentColour - 1 : SIDE_COLOUR[side > 0.5 ? 1 : 0]!,
      dim,
    );
    shadow.visible = body.visible = accent.visible = true;
  }

  commit(light: number) {
    this.light = light;
    for (let k = this.count; k < this.bodies.length; k++)
      this.bodies[k]!.visible = this.accents[k]!.visible = this.shadows[k]!.visible = false;
  }

  private newSprite(texture: Texture, tint: number, anchor: [number, number]) {
    const sprite = new Sprite(texture);
    sprite.anchor.set(anchor[0], anchor[1]);
    sprite.tint = tint;
    this.root.addChild(sprite);
    return sprite;
  }

  destroy() {
    for (const sprite of [...this.shadows, ...this.bodies, ...this.accents]) sprite.destroy();
    this.shadows.length = this.bodies.length = this.accents.length = 0;
    // The frames only: the atlas picture belongs to the sheet.
    this.base.destroy(false);
    this.accent.destroy(false);
  }
}

/** The grey a sprite is multiplied by in dim water (the live shader dims and cools the same way). */
export function lightTint(light: number): number {
  const t = Math.max(0, Math.min(1, light)),
    r = 0.42 + 0.58 * t,
    g = 0.52 + 0.48 * t,
    b = 0.72 + 0.28 * t;
  return (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
}

function mulColour(a: number, b: number): number {
  const r = (((a >> 16) & 255) * ((b >> 16) & 255)) / 255,
    g = (((a >> 8) & 255) * ((b >> 8) & 255)) / 255,
    bl = ((a & 255) * (b & 255)) / 255;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

/** The sprite atlas: its table (one frame per weapon, plus its accent); the table names its picture. */
const SPRITE_TABLE_FILE = 'guns.json';

interface SpriteFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  pivot: [number, number];
}

interface SpriteSheet {
  source: ImageSource;
  frames: Record<string, SpriteFrame>;
  parts: Record<string, { gun?: string }>;
  warmed: boolean;
}

/** The shot fields the recoil reads (`Projectile` has them; nothing is written). */
export interface FiredShot {
  uid: number;
  owner?: number;
  partType?: number;
  age?: number;
  /** Where it was born, in the field's units. */
  x?: number;
  y?: number;
}

/** A fresh shot waiting to be matched to the one gun that fired it (`part` once matched). */
interface Kick {
  owner: number;
  type: number;
  x: number;
  y: number;
  at: number;
  part?: number;
}

/** A shot this young (in steps) is a new one whose gun is kicked. */
const FRESH_STEPS = 3;

declare global {
  interface Window {
    /** Tests and captures only: switches how the guns are drawn at run time (`guns=` sets the start). */
    __soaptankGunMode?: GunMode;
  }
}

export class GunLive {
  readonly root = new Container();
  private readonly asked: GunMode;
  /** True when the live shader links here; when it does not, `live` falls back to the sprites. */
  private readonly liveOk: boolean;
  /** One cache per way of drawing, made when first used; the ones not in use are swept empty. */
  private readonly caches: Partial<Record<'live' | 'sprite', GunCache<GunAsset>>> = {};
  private readonly covered = new Set<number>();
  private readonly seenShots = new Set<number>();
  private recent: Kick[] = [];
  private readonly models = new GunModels();
  private readonly ready = new WeakSet<GunAsset>();
  private warmedThisFrame = false;
  private warmWorst = 0;
  private frameInstances = 0;
  /** The visible area in layer pixels (guns outside it are not uploaded), or null: no culling. */
  private view: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private light = 1;
  private sweptAt = 0;
  private frameTriangles = 0;
  private sheet?: Promise<SpriteSheet>;
  private sheetBytes = 0;
  private sheetReady = false;

  /**
   * `gl` is needed for `live` only: when its shader does not link, the layer draws sprites.
   * `renderer` lets a new model's textures go up one per frame (without it they go up at first draw).
   */
  constructor(
    mode: GunMode,
    gl?: WebGL2RenderingContext | null,
    private readonly renderer: WebGLRenderer | null = null,
    /** The picture maker's: guns no picture holds are kept up to this many bytes (`GunCache`). */
    private readonly budgetBytes?: number,
  ) {
    this.asked = mode;
    const checked = gl ? gunShaderWorks(gl) : { ok: false, log: 'no WebGL2 context' };
    if (!checked.ok && mode === 'live')
      console.warn('photoreal: gun shader failed, using sprites', checked.log);
    this.liveOk = checked.ok;
    // The full export's table, when it is served; until then (or without it) the proof's three.
    if (mode !== 'ring' && typeof fetch === 'function' && renderer) this.loadManifest();
  }

  private loadManifest() {
    this.manifestSettled = false;
    this.manifestFailed = false;
    void photorealJson<unknown>(GUN_MANIFEST_FILE)
      .then((json) => {
        const manifest = parseGunManifest(json);
        if (manifest) this.models.set(manifest);
        else this.manifestFailed = true;
      })
      .catch(() => {
        this.manifestFailed = true;
      })
      .finally(() => {
        this.manifestSettled = true;
      });
  }

  /** False while the table of the gun models is still being fetched. */
  private manifestSettled = true;
  /** True when the table could not be read: no weapon has a model then, which is not "no gun". */
  private manifestFailed = false;

  /**
   * The picture maker's question (it never draws a ring or the old gun art): are the guns of these
   * weapons all in (`ready`), still to come (`waiting`) or is one lost (`failed`)? A failed one is
   * asked for again at once, so the caller's next ask is a retry. Weapons the table has no model for
   * (the enemy behaviours) are not guns. The ring route has no guns, so it cannot make a picture.
   */
  status(partTypes: Iterable<number>): 'ready' | 'waiting' | 'failed' {
    if (!this.manifestSettled) return 'waiting';
    if (this.manifestFailed) {
      this.loadManifest();
      return 'failed';
    }
    const cache = this.cacheFor(this.mode);
    if (!cache) return 'failed';
    const now = renderTimeMs();
    let waiting = false,
      failed = false;
    for (const type of partTypes) {
      if (!this.models.has(type)) continue;
      const asset = cache.want(type, now);
      if (cache.state(type) === 'failed') {
        cache.retry(type);
        failed = true;
      } else if (!asset || !this.ready.has(asset)) waiting = true;
    }
    return failed ? 'failed' : waiting ? 'waiting' : 'ready';
  }

  /** Of the guns of these weapons that have a model, the share that is up on the GPU, 0 to 1. */
  progress(partTypes: Iterable<number>): number {
    const cache = this.cacheFor(this.mode);
    if (!this.manifestSettled || !cache) return 0;
    const now = renderTimeMs(),
      types = [...new Set(partTypes)].filter((type) => this.models.has(type));
    if (!types.length) return 1;
    const up = types.filter((type) => {
      const asset = cache.want(type, now);
      return cache.state(type) === 'failed' || (!!asset && this.ready.has(asset));
    });
    return up.length / types.length;
  }

  /**
   * Puts up to `count` loaded guns' next textures on the GPU, without a draw (with nothing else
   * running behind, the maker can take several in one turn).
   */
  warmSome(count: number) {
    for (const cache of Object.values(this.caches))
      cache.each((asset) => {
        while (count > 0 && !this.ready.has(asset)) {
          count--;
          if (asset.warm(this.renderer)) this.ready.add(asset);
        }
      });
  }

  /**
   * True while a gun of these weapons is still to come: the table is not in, or a model is loading
   * or not yet up on the GPU. Weapons without a model, a failed load and the ring route are not
   * waited for (they keep the gold ring). Starts the load of each, like `prefetch`.
   */
  pending(partTypes: Iterable<number>): boolean {
    if (!this.manifestSettled) return true;
    const cache = this.cacheFor(this.mode);
    if (!cache) return false;
    const now = renderTimeMs();
    let waiting = false;
    for (const type of partTypes) {
      if (!this.models.has(type)) continue;
      const asset = cache.want(type, now),
        state = cache.state(type);
      if (state === 'failed') continue;
      if (!asset || !this.ready.has(asset)) waiting = true;
    }
    return waiting;
  }

  /**
   * One loose gun (a gun that fell off a popped tank): drawn like the guns of a tank, at layer pixel
   * `x`, `y`, `radius` layer pixels per model unit, `angle` the barrel's heading in radians, `sink`
   * 0..1 (it shrinks a little and fades as it goes under), `side` 0 player, 1 enemy. Call between
   * `begin` and `end` of the frame. False when the model is not drawn (not loaded yet, or no model:
   * the caller then draws its own ring). The shader has no tilt: a tilt is for the caller to fake.
   */
  drawLooseGun(
    partType: number,
    x: number,
    y: number,
    radius: number,
    angle: number,
    sink: number,
    alpha: number,
    side = 1,
  ): boolean {
    const cache = this.cacheFor(this.mode);
    if (!cache) return false;
    const asset = cache.want(partType, renderTimeMs());
    if (!asset || !this.usable(asset)) return false;
    const s = Math.max(0, Math.min(1, sink));
    this.put(
      asset,
      partType,
      { x, y, scale: gunScale(radius) * (1 - 0.3 * s), turn: angle, kick: 0 },
      alpha * (1 - s),
      side,
    );
    this.frameTriangles += asset.triangles;
    this.frameInstances++;
    return true;
  }

  /** The visible area of the layer: `rootX`, `rootY` are the layer's origin in its pixels. */
  setView(rootX: number, rootY: number, width: number, height: number) {
    this.view = { x0: -rootX, y0: -rootY, x1: width - rootX, y1: height - rootY };
  }

  /** How the guns are drawn now: the run-time switch, else the address; live needs its shader. */
  get mode(): GunMode {
    const asked = (globalThis as { window?: Window }).window?.__soaptankGunMode ?? this.asked;
    return asked === 'live' && !this.liveOk ? 'sprite' : asked;
  }

  private cacheFor(mode: GunMode): GunCache<GunAsset> | null {
    if (mode === 'ring') return null;
    return (this.caches[mode] ??= new GunCache<GunAsset>(
      (id) => (mode === 'live' ? this.loadLive(id) : this.loadSprite(id)),
      { has: (id) => this.models.has(id), budgetBytes: this.budgetBytes },
    ));
  }

  /** The picture `holder` needs these weapons: they are not freed while it does. */
  hold(holder: number, partTypes: Iterable<number>) {
    this.cacheFor(this.mode)?.hold(holder, partTypes);
  }

  /** The picture `holder` is done with its weapons; what is past the budget is freed at once. */
  releaseHold(holder: number) {
    this.eachCache((cache) => cache.release(holder));
  }

  private eachCache(visit: (cache: GunCache<GunAsset>) => void) {
    for (const cache of Object.values(this.caches)) visit(cache);
  }

  private async loadLive(id: number): Promise<GunAsset> {
    const url = this.models.url(id),
      mesh = readGltfMesh(await fetchBytes(url)),
      geometry = buildGunGeometry(mesh),
      [base, normal, orm] = await Promise.all([
        decode(mesh.base, url),
        decode(mesh.normal, url),
        decode(mesh.orm, url),
      ]);
    return new LiveGun(this.root, geometry, { base, normal, orm });
  }

  /** The sprite atlas (`guns.json` + its picture), fetched once, when the first sprite gun is wanted. */
  private loadSheet(): Promise<SpriteSheet> {
    return (this.sheet ??= (async () => {
      const table = await photorealJson<{
        image: string;
        frames: SpriteSheet['frames'];
        parts: SpriteSheet['parts'];
      }>(SPRITE_TABLE_FILE);
      const bytes = await photorealBytes(table.image),
        bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/webp' }), {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        });
      this.sheetBytes = textureBytes(bitmap.width, bitmap.height);
      this.sheetReady = true;
      return {
        source: mipSource(bitmap, false),
        frames: table.frames,
        parts: table.parts,
        warmed: false,
      };
    })().catch((error: unknown) => {
      this.sheet = undefined;
      throw error;
    }));
  }

  private async loadSprite(id: number): Promise<GunAsset> {
    const sheet = await this.loadSheet(),
      name = sheet.parts[String(id)]?.gun ?? String(id),
      base = sheet.frames[name],
      accent = sheet.frames[`${name}-accent`];
    if (!base || !accent) throw new Error(`photoreal: no sprite frame for gun ${id}`);
    const frame = (f: SpriteFrame) =>
      new Texture({ source: sheet.source, frame: new Rectangle(f.x, f.y, f.w, f.h) });
    const anchor = (f: SpriteFrame): [number, number] => [f.pivot[0] / f.w, f.pivot[1] / f.h];
    return new SpriteGun(
      this.root,
      this.models.body(id),
      frame(base),
      frame(accent),
      { base: anchor(base), accent: anchor(accent) },
      (renderer) => {
        if (!sheet.warmed) {
          sheet.warmed = true;
          renderer?.texture.initSource(sheet.source);
        }
        return true;
      },
    );
  }

  /** Adds one gun instance, with the table's scale and accent for its weapon. */
  private put(asset: GunAsset, type: number, pose: GunPose, alpha: number, side: number) {
    pose.scale *= this.models.scale(type);
    asset.add(pose, alpha, side, this.models.accent(type));
  }

  /**
   * How far a loaded gun and its shadow reach from the pivot, per unit of its fixed radius; null
   * while it is not in.
   */
  boxOf(type: number): GunBox | null {
    const asset = this.cacheFor(this.mode)?.want(type, renderTimeMs());
    if (!asset) return null;
    const k = BASE_BOOST * this.models.scale(type),
      { minX, maxX, minY, maxY } = asset.extent;
    return {
      minX: minX * k,
      // The blurred shadow falls to the lower right, past the gun itself.
      maxX: maxX * k + (SHADOW_DX + SHADOW_BLUR) * k,
      minY: minY * k,
      maxY: maxY * k + (SHADOW_DY + SHADOW_BLUR) * k,
    };
  }

  /** The world light now, once per draw. */
  setLight(light: number) {
    this.light = light;
  }

  begin() {
    this.frameTriangles = 0;
    this.frameInstances = 0;
    this.warmedThisFrame = false;
    this.eachCache((cache) => cache.each((asset) => asset.reset()));
  }

  /**
   * True when the asset may be drawn. A loaded asset first goes up to the GPU one texture per frame
   * (one asset at a time), and its weapon keeps the ring meanwhile; the time that takes is noted.
   */
  private usable(asset: GunAsset): boolean {
    if (this.ready.has(asset)) return true;
    if (this.warmedThisFrame) return false;
    this.warmedThisFrame = true;
    const t0 = performance.now(),
      done = asset.warm(this.renderer),
      took = performance.now() - t0;
    if (took > this.warmWorst) this.warmWorst = took;
    if (done) this.ready.add(asset);
    return false;
  }

  /**
   * One tank's guns. Returns the weapon parts drawn here (the film then leaves their gold ring
   * out), or null when there are none.
   */
  addTank(
    tank: FilmTank,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    base: Float64Array = circles,
    anchors?: GunAnchors,
  ): ReadonlySet<number> | null {
    const cache = this.cacheFor(this.mode);
    if (!cache) return null;
    const now = renderTimeMs(),
      side = tank.side === 'enemy' ? 1 : 0;
    this.covered.clear();
    this.matchKicks(tank, matrix, circles, count, anchors);
    const view = this.view;
    // The gun's size is its bubble's radius before the wobble (`base`): a steel gun does not
    // breathe; its place follows the wobbling bubble, and only the recoil slides it along its barrel.
    const designParts = (tank as { design?: { parts?: { scale?: number }[] } }).design?.parts,
      layerScale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)) || 1;
    forEachCollar(
      matrix,
      circles,
      count,
      (place) => {
        // A fixed size: the part's New-look radius and design scale (decision 227), not the
        // animated circle. The margin below (3 radii) holds the biggest reach, 1.9 x 1.25.
        place.radius =
          fixedGunRadius(place.type, designParts?.[place.part]?.scale, place.radius / layerScale) *
          layerScale;
        const asset = cache.want(place.type, now);
        if (!asset || !this.usable(asset)) return;
        // Covered even when off screen: the film then draws no ring glow for it either.
        this.covered.add(place.part);
        // A gun out of view is not uploaded or drawn (a margin of its reach and its shadow).
        const m = place.radius * 3;
        if (
          view &&
          (place.x < view.x0 - m ||
            place.x > view.x1 + m ||
            place.y < view.y0 - m ||
            place.y > view.y1 + m)
        )
          return;
        // Only the gun that fired is kicked: the latest matched shot of this tank and part.
        let kickedAt = -1;
        for (const kick of this.recent)
          if (kick.owner === tank.uid && kick.part === place.part && kick.at > kickedAt)
            kickedAt = kick.at;
        this.put(
          asset,
          place.type,
          gunPose(place, kickedAt < 0 ? -1 : now - kickedAt),
          place.alpha,
          side,
        );
        this.frameTriangles += asset.triangles;
        this.frameInstances++;
      },
      base,
      anchors,
    );
    return this.covered.size > 0 ? this.covered : null;
  }

  /**
   * Finds the gun of `tank` that fired each new shot of it: among its guns of the shot's weapon,
   * the one whose direction from the tank's centre is closest to the shot's (the shot is born at
   * the muzzle). Done once per shot; render only.
   */
  private matchKicks(
    tank: FilmTank,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    anchors?: GunAnchors,
  ) {
    const pos = tank as { x?: number; y?: number };
    for (const kick of this.recent) {
      if (kick.owner !== tank.uid || kick.part !== undefined) continue;
      const rx = pos.x === undefined ? 0 : kick.x - pos.x,
        ry = pos.y === undefined ? 0 : kick.y - pos.y,
        rl = Math.hypot(rx, ry);
      let best = -1,
        bestScore = -2;
      forEachCollar(
        matrix,
        circles,
        count,
        (place) => {
          if (place.type !== kick.type) return;
          const gx = place.x - matrix.tx,
            gy = place.y - matrix.ty,
            gl = Math.hypot(gx, gy),
            score = gl < 1e-3 || rl < 1e-3 ? 0 : (gx * rx + gy * ry) / (gl * rl);
          if (score > bestScore) {
            bestScore = score;
            best = place.part;
          }
        },
        circles,
        anchors,
      );
      if (best >= 0) kick.part = best;
    }
  }

  /**
   * True when a model (live or sprite) is drawn for this weapon right now: loaded and up on the GPU.
   * Then the film leaves out the old gun art's small bubbles of the part (`GunArtFilter`); until
   * then (ring route, loading, failed) the part keeps all its bubbles.
   */
  modelDrawn(partType: number): boolean {
    const asset = this.cacheFor(this.mode)?.peek(partType);
    return asset !== null && asset !== undefined && this.ready.has(asset);
  }

  /** Puts the next loaded gun that is not up yet on the GPU (one texture a frame, drawn or not). */
  private warmNext() {
    this.eachCache((cache) =>
      cache.each((asset) => {
        if (!this.warmedThisFrame && !this.ready.has(asset)) this.usable(asset);
      }),
    );
  }

  end() {
    this.warmNext();
    this.eachCache((cache) => cache.each((asset) => asset.commit(this.light)));
    const now = renderTimeMs();
    if (now - this.sweptAt > 1000) {
      this.sweptAt = now;
      this.eachCache((cache) => cache.sweep(now));
      this.recent = this.recent.filter((kick) => now - kick.at <= 2000);
    }
  }

  /** The weapons of tanks in the current field, in view or not: they are about to come. */
  prefetch(partTypes: Iterable<number>) {
    const cache = this.cacheFor(this.mode);
    if (!cache) return;
    const now = renderTimeMs();
    for (const type of partTypes) cache.want(type, now);
  }

  /**
   * A shot that is new this draw kicks the one gun that fired it (found by `matchKicks`): the gun
   * moves back a little along its barrel and returns. Render only: it reads the shots, nothing is
   * written to them.
   */
  noteShots(shots: ArrayLike<FiredShot>) {
    if (this.mode === 'ring') return;
    const now = renderTimeMs();
    for (let i = 0; i < shots.length; i++) {
      const shot = shots[i]!;
      if (this.seenShots.has(shot.uid)) continue;
      this.seenShots.add(shot.uid);
      if (shot.owner === undefined || !shot.partType || (shot.age ?? 0) > FRESH_STEPS) continue;
      if (this.recent.length < 256)
        this.recent.push({
          owner: shot.owner,
          type: shot.partType,
          x: shot.x ?? 0,
          y: shot.y ?? 0,
          at: now,
        });
    }
    if (this.seenShots.size > 4000) this.seenShots.clear();
  }

  /** The graphics memory the loaded guns hold, in bytes. */
  get bytes(): number {
    let total = 0;
    this.eachCache((cache) => (total += cache.bytes));
    return total + (this.sheetReady ? this.sheetBytes : 0);
  }

  /** Guns drawn in the last frame (those out of view are not counted). */
  get instances(): number {
    return this.frameInstances;
  }

  /** The longest time one texture upload took, in ms (a new weapon goes up one texture a frame). */
  get worstWarmMs(): number {
    return this.warmWorst;
  }

  /** Triangles drawn by the guns in the last frame (one instance's triangles each). */
  get triangles(): number {
    return this.frameTriangles;
  }

  destroy() {
    this.eachCache((cache) => cache.destroy());
    this.sheet?.then((sheet) => sheet.source.destroy()).catch(() => undefined);
    this.sheetReady = false;
    this.root.destroy({ children: true });
  }
}
