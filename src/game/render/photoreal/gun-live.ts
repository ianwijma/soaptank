// The guns of the photoreal film layer (docs/photoreal-test-spec.md, package 9): each a lit 3D model.
// While a gun is still loading its bubble shows without one; there is no stand-in picture
// (decision 287). The guns sit under the film's collars.
//
// One instanced draw per model in view (`gun-live-shader-source.ts`), the model's triangles sorted
// back to front once at load (no depth buffer), a flat soft shadow in the same draw, one instance per
// gun. Pixi 8's own WebGL2 context only: no second canvas, no library.

import {
  Buffer,
  BufferImageSource,
  BufferUsage,
  Container,
  Geometry,
  GlProgram,
  ImageSource,
  Mesh,
  Shader,
  type TextureSource,
  type WebGLRenderer,
} from 'pixi.js';
import { photorealBytes, photorealJson, photorealPathOf } from './file-loader';
import type { FilmMatrix, FilmTank } from '../tank-film-hook';
import { renderTimeMs } from '../render-clock';
import { barrelHeading, forEachCollar } from './collars';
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

/** The most guns of one model drawn at once. */
export const MAX_GUN_INSTANCES = 128;

/** Where the shadow falls, in units of the part's radius (lower right, the light is top left). */
const SHADOW_DX = 0.1;
const SHADOW_DY = 0.14;
/** How far the shadow's soft edge shows past the gun's own, in the same units. */
const SHADOW_BLUR = 0.25;

/**
 * How far a gun reaches from its pivot, per unit of its fixed radius, when its part is turned by
 * `angle` (radians): drawn as `forEachCollar` and the shader place it, with its own heading.
 * `modelScale` is the table's scale of the model.
 */
export function turnedGunBox(
  outline: Float32Array,
  type: number,
  modelScale: number,
  angle: number,
  shadow: boolean,
): GunBox {
  const k = BASE_BOOST * modelScale,
    turn = angle + barrelHeading(type),
    cos = Math.cos(turn) * k,
    sin = Math.sin(turn) * k,
    box = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  for (let i = 0; i < outline.length; i += 2) {
    const x = outline[i]! * cos - outline[i + 1]! * sin,
      y = outline[i]! * sin + outline[i + 1]! * cos;
    box.minX = Math.min(box.minX, x);
    box.maxX = Math.max(box.maxX, x);
    box.minY = Math.min(box.minY, y);
    box.maxY = Math.max(box.maxY, y);
  }
  if (shadow) {
    // The blurred shadow falls to the lower right, past the gun itself, however it is turned.
    box.maxX += (SHADOW_DX + SHADOW_BLUR) * k;
    box.maxY += (SHADOW_DY + SHADOW_BLUR) * k;
  }
  return box;
}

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
  readonly cpuBytes: number;
  /** How far the housing reaches, in units (for the fit inside the bubble). */
  readonly bodyRadius: number;
  /** The corners of the whole gun from above, in units (for the fit inside a picture). */
  readonly outline: Float32Array;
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

// The cache decides how long a gun lives: Pixi's own cleanup of idle textures must not take one
// that was brought up early off the GPU again, to go up all at once at its first draw.
const mipSource = (bitmap: ImageBitmap, data: boolean) =>
  new ImageSource({
    resource: bitmap,
    scaleMode: 'linear',
    mipmapFilter: 'linear',
    autoGenerateMipmaps: true,
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
    alphaMode: data ? 'no-premultiply-alpha' : 'premultiply-alpha-on-upload',
    autoGarbageCollect: false,
  });

/** The graphics memory of a mipmapped RGBA texture, in bytes. */
export const textureBytes = (w: number, h: number) => Math.round(w * h * 4 * (4 / 3));

/**
 * The guns loaded ahead of their tank (those not on the current field) are kept up to this many
 * bytes, on the GPU and decoded together: about eight models of the usual 512 px.
 */
export const UPCOMING_GUN_BYTES = 64 * 1024 * 1024;
/** What one model of 512 px weighs, for a gun not loaded yet. */
const GUN_BYTES_GUESS = 3 * (textureBytes(512, 512) + 512 * 512 * 4);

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
  readonly outline: Float32Array;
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
    this.outline = geometry.outline;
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
      autoGarbageCollect: false,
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
    /** Tests only: set an array to get `[tank uid, weapon, gun drawn]` of every gun of each draw. */
    __soaptankGunLog?: [number, number, boolean][];
  }
}

export class GunLive {
  readonly root = new Container();
  private readonly cache: GunCache<GunAsset>;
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
  /** The guns of the current field: loaded at once, and uploaded before any other. */
  private field: ReadonlySet<number> = new Set();
  /** The guns that may soon be seen, most likely first. */
  private upcoming: readonly number[] = [];

  /**
   * `renderer` lets a new model's textures go up one per frame (without it they go up at first
   * draw, and no table of models is fetched).
   */
  constructor(
    private readonly renderer: WebGLRenderer | null = null,
    /** The picture maker's: guns no picture holds are kept up to this many bytes (`GunCache`). */
    budgetBytes?: number,
  ) {
    this.cache = new GunCache<GunAsset>((id) => this.load(id), {
      has: (id) => this.models.has(id),
      budgetBytes,
      onLoad: (type) => this.onLoad?.(type),
    });
    if (typeof fetch === 'function' && renderer) this.loadManifest();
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
   * The picture maker's question: are the guns of these weapons all in (`ready`), still to come
   * (`waiting`) or is one lost (`failed`)? A failed one is asked for again at once, so the caller's
   * next ask is a retry. Weapons the table has no model for (the enemy behaviours) are not guns.
   */
  status(partTypes: Iterable<number>): 'ready' | 'waiting' | 'failed' {
    this.lost = [];
    this.failed = [];
    if (!this.manifestSettled) return 'waiting';
    if (this.manifestFailed) {
      this.loadManifest();
      return 'failed';
    }
    const now = renderTimeMs();
    let waiting = false,
      failed = false;
    for (const type of partTypes) {
      if (!this.models.has(type)) continue;
      const asset = this.cache.want(type, now);
      if (this.cache.state(type) === 'failed') {
        this.cache.retry(type);
        this.lost.push(type);
        this.failed.push(type);
        failed = true;
      } else if (!asset || !this.ready.has(asset)) {
        this.lost.push(type);
        waiting = true;
      }
    }
    return failed ? 'failed' : waiting ? 'waiting' : 'ready';
  }

  private lost: number[] = [];
  private skipped: ReadonlySet<number> = new Set();
  private failed: number[] = [];
  /** Called with each weapon whose model has loaded (the picture maker's). */
  onLoad: ((partType: number) => void) | null = null;

  /** Those of `lostGuns` whose load failed; the others are still to come. */
  get failedGuns(): readonly number[] {
    return this.failed;
  }

  /** The weapons that made the last `status` not `ready` (none when the table did). */
  get lostGuns(): readonly number[] {
    return this.lost;
  }

  /** The weapons drawn without their gun from now on, and not loaded for a draw. */
  skip(partTypes: ReadonlySet<number>) {
    this.skipped = partTypes;
  }

  /** Of the guns of these weapons that have a model, the share that is up on the GPU, 0 to 1. */
  progress(partTypes: Iterable<number>): number {
    if (!this.manifestSettled) return 0;
    const now = renderTimeMs(),
      types = [...new Set(partTypes)].filter((type) => this.models.has(type));
    if (!types.length) return 1;
    const up = types.filter((type) => {
      const asset = this.cache.want(type, now);
      return this.cache.state(type) === 'failed' || (!!asset && this.ready.has(asset));
    });
    return up.length / types.length;
  }

  /**
   * Puts up to `count` loaded guns' next textures on the GPU, without a draw (with nothing else
   * running behind, the maker can take several in one turn).
   */
  warmSome(count: number) {
    this.cache.each((asset) => {
      while (count > 0 && !this.ready.has(asset)) {
        count--;
        if (asset.warm(this.renderer)) this.ready.add(asset);
      }
    });
  }

  /**
   * True while a gun of these weapons is still to come: the table is not in, or a model is loading
   * or not yet up on the GPU. Weapons without a model and a failed load are not waited for. Starts
   * the load of each, like `prefetch`.
   */
  pending(partTypes: Iterable<number>): boolean {
    if (!this.manifestSettled) return true;
    const now = renderTimeMs();
    let waiting = false;
    for (const type of partTypes) {
      if (!this.models.has(type)) continue;
      const asset = this.cache.want(type, now);
      if (this.cache.state(type) === 'failed') continue;
      if (!asset || !this.ready.has(asset)) waiting = true;
    }
    return waiting;
  }

  /**
   * One loose gun (a gun that fell off a popped tank): drawn like the guns of a tank, at layer pixel
   * `x`, `y`, `radius` layer pixels per model unit, `angle` the barrel's heading in radians, `sink`
   * 0..1 (it shrinks a little and fades as it goes under), `side` 0 player, 1 enemy. Call between
   * `begin` and `end` of the frame. False when the model is not drawn (not loaded yet, or no model).
   * The shader has no tilt: a tilt is for the caller to fake.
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
    const asset = this.cache.want(partType, renderTimeMs());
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

  /** The picture `holder` needs these weapons: they are not freed while it does. */
  hold(holder: number, partTypes: Iterable<number>) {
    this.cache.hold(holder, partTypes);
  }

  /** The picture `holder` is done with its weapons; what is past the budget is freed at once. */
  releaseHold(holder: number) {
    this.cache.release(holder);
  }

  private async load(id: number): Promise<GunAsset> {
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

  /** Adds one gun instance, with the table's scale and accent for its weapon. */
  private put(asset: GunAsset, type: number, pose: GunPose, alpha: number, side: number) {
    pose.scale *= this.models.scale(type);
    asset.add(pose, alpha, side, this.models.accent(type));
  }

  /**
   * How far a loaded gun reaches from the pivot when its part is turned by `angle`, per unit of its
   * fixed radius, with its shadow when asked; null while it is not in.
   */
  boxOf(type: number, angle: number, shadow: boolean): GunBox | null {
    const asset = this.cache.want(type, renderTimeMs());
    return asset && turnedGunBox(asset.outline, type, this.models.scale(type), angle, shadow);
  }

  /** The world light now, once per draw. */
  setLight(light: number) {
    this.light = light;
  }

  begin() {
    this.frameTriangles = 0;
    this.frameInstances = 0;
    this.warmedThisFrame = false;
    this.cache.each((asset) => asset.reset());
  }

  /**
   * True when the asset may be drawn. A loaded asset first goes up to the GPU one texture per frame
   * (one asset at a time), and its bubble shows alone meanwhile; the time that takes is noted.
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

  /** One tank's guns. */
  addTank(
    tank: FilmTank,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    base: Float64Array = circles,
  ) {
    const now = renderTimeMs(),
      side = tank.side === 'enemy' ? 1 : 0;
    this.matchKicks(tank, matrix, circles, count);
    const view = this.view,
      log = (globalThis as { window?: Window }).window?.__soaptankGunLog;
    // The gun's size is its bubble's radius before the wobble (`base`): a steel gun does not
    // breathe; its place follows the wobbling bubble, and only the recoil slides it along its barrel.
    const designParts = (tank as { design?: { parts?: { scale?: number }[] } }).design?.parts,
      layerScale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)) || 1;
    forEachCollar(
      matrix,
      circles,
      count,
      (place) => {
        // A fixed size: the part's drawn radius and design scale (decision 227), not the
        // animated circle. The margin below (3 radii) holds the biggest reach, 1.9 x 1.25.
        place.radius =
          fixedGunRadius(place.type, designParts?.[place.part]?.scale, place.radius / layerScale) *
          layerScale;
        if (this.skipped.has(place.type)) return;
        const asset = this.cache.want(place.type, now),
          usable = !!asset && this.usable(asset);
        if (this.models.has(place.type)) log?.push([tank.uid, place.type, usable]);
        if (!asset || !usable) return;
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
    );
  }

  /**
   * Finds the gun of `tank` that fired each new shot of it: among its guns of the shot's weapon,
   * the one whose direction from the tank's centre is closest to the shot's (the shot is born at
   * the muzzle). Done once per shot; render only.
   */
  private matchKicks(tank: FilmTank, matrix: FilmMatrix, circles: Float64Array, count: number) {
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
      );
      if (best >= 0) kick.part = best;
    }
  }

  /**
   * True when this weapon is drawn as a model: the film then leaves out the old gun art's small
   * bubbles of the part (`GunArtFilter`), also while the model is still on its way.
   */
  hasModel(partType: number): boolean {
    return this.models.has(partType);
  }

  /** Puts the next loaded gun that is not up yet on the GPU (one texture a frame, drawn or not). */
  private warmNext() {
    // The current field's (and during a crossing the next field's) first.
    for (const here of [true, false])
      this.cache.each((asset, type) => {
        if (!this.warmedThisFrame && this.field.has(type) === here && !this.ready.has(asset))
          this.usable(asset);
      });
  }

  end() {
    this.warmNext();
    this.cache.each((asset) => asset.commit(this.light));
    const now = renderTimeMs();
    if (now - this.sweptAt > 1000) {
      this.sweptAt = now;
      this.cache.sweep(now);
      this.recent = this.recent.filter((kick) => now - kick.at <= 2000);
    }
  }

  /** The weapons of tanks in the current field, in view or not: they are about to come. */
  prefetch(partTypes: Iterable<number>) {
    this.field = new Set(partTypes);
    const now = renderTimeMs();
    for (const type of this.field) this.cache.want(type, now);
  }

  /** The weapons that may soon be seen (`upcoming-guns.ts`), most likely first. */
  setUpcoming(partTypes: readonly number[]) {
    this.upcoming = partTypes;
  }

  /**
   * Once per frame: keeps the upcoming guns that are in, and starts the next one's load when nothing
   * else is loading or going up, so they never come all at once. Up to `UPCOMING_GUN_BYTES`.
   */
  loadUpcoming() {
    if (!this.manifestSettled) return;
    let busy = this.cache.loading;
    this.cache.each((asset) => (busy ||= !this.ready.has(asset)));
    const now = renderTimeMs();
    let bytes = 0;
    for (const type of this.upcoming) {
      if (!this.models.has(type) || this.field.has(type)) continue;
      const state = this.cache.state(type);
      if (state === 'failed') continue;
      if (state === 'none') {
        if (!busy && bytes + GUN_BYTES_GUESS <= UPCOMING_GUN_BYTES) this.cache.want(type, now);
        return;
      }
      const asset = this.cache.want(type, now);
      bytes += asset ? asset.bytes + asset.cpuBytes : GUN_BYTES_GUESS;
      if (bytes >= UPCOMING_GUN_BYTES) return;
    }
  }

  /**
   * A shot that is new this draw kicks the one gun that fired it (found by `matchKicks`): the gun
   * moves back a little along its barrel and returns. Render only: it reads the shots, nothing is
   * written to them.
   */
  noteShots(shots: ArrayLike<FiredShot>) {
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
    return this.cache.bytes;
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
    this.cache.destroy();
    this.root.destroy({ children: true });
  }
}
