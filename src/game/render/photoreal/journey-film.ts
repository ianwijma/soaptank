// The photoreal pinch-off journey, drawn (docs/photoreal-journey-spec.md). One full-view quad with a
// custom shader in the `walls` layer draws the films of the arena the tank leaves, the one it enters
// and the tank's own bubble as one smooth union, while a press, a transit or a ring on is going on;
// the arena film leaves those two fields out for that time. Tiny bubbles are one more mesh of up to
// 64 small quads. The shapes come from `journey-track.ts` and `journey-state.ts`; this file only
// turns them into uniforms and vertices. Outside the journey the layer is hidden and costs nothing.

import {
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  Shader,
  Texture,
  type TextureSource,
} from 'pixi.js';
import type { Field } from '../../core/types';
import type { LoadedPicture } from './assets';
import { ARENA_FILM_BAND, writeRim, type ArenaLight } from './arena-film';
import {
  JOURNEY_FRAGMENT,
  JOURNEY_VERTEX,
  TINY_FRAGMENT,
  TINY_VERTEX,
} from './journey-shader-source';
import { MAX_TINY, type JourneyBlob } from './journey-state';
import {
  JourneyTrack,
  type JourneyDraw,
  type JourneyPlacement,
  type JourneyWorld,
} from './journey-track';

/** The faint veil of the arena film (premultiplied), the same as `ArenaFilm`'s. */
const VEIL = { colour: [0.86, 0.9, 0.9] as const, alpha: 0.06 };
/** The quad reaches this far past the view, for the screen shake. */
const VIEW_MARGIN = 64;
/** The own bubble's colour band is this share of the arena's, never under 6 layer px. */
const MIN_OWN_BAND = 6;
const FLOATS_PER_VERTEX = 6;

/**
 * Compiles and links the journey's two shaders once on `gl`, the way the driver will, and says
 * whether they work. A phone whose driver refuses them keeps today's slide with the new arena edge.
 */
export function journeyShaderWorks(gl: WebGL2RenderingContext): { ok: boolean; log: string } {
  const logs: string[] = [];
  let ok = true;
  for (const [vertexSource, fragmentSource] of [
    [JOURNEY_VERTEX, JOURNEY_FRAGMENT],
    [TINY_VERTEX, TINY_FRAGMENT],
  ] as const) {
    const make = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const vertex = make(gl.VERTEX_SHADER, vertexSource),
      fragment = make(gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    let good = false;
    if (vertex && fragment && program) {
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      good =
        !!gl.getShaderParameter(vertex, gl.COMPILE_STATUS) &&
        !!gl.getShaderParameter(fragment, gl.COMPILE_STATUS) &&
        !!gl.getProgramParameter(program, gl.LINK_STATUS);
      if (!good)
        logs.push(
          [
            gl.getShaderInfoLog(vertex),
            gl.getShaderInfoLog(fragment),
            gl.getProgramInfoLog(program),
          ]
            .filter(Boolean)
            .join(' | '),
        );
    } else logs.push('no shader or program could be made');
    if (program) gl.deleteProgram(program);
    if (vertex) gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    ok &&= good;
  }
  return { ok, log: logs.join(' || ') };
}

/** What the film needs once per draw from the scene (the same numbers the tank film's lens takes). */
export interface JourneyScene {
  background: TextureSource;
  lens: boolean;
  rootX: number;
  rootY: number;
  width: number;
  height: number;
}

/** One film shape's uniforms: centre, radius and state, modes, bump, ripple. */
interface BlobUniforms {
  c: Float32Array;
  m0: Float32Array;
  m1: Float32Array;
  bump: Float32Array;
  rd: Float32Array;
  rp: Float32Array;
}

const vec4 = () => new Float32Array(4);

export class JourneyFilm {
  /** Goes in the walls layer, above the arena film. */
  readonly root = new Container();
  readonly track = new JourneyTrack();
  private readonly shader: Shader;
  private readonly tinyShader: Shader;
  private readonly filmMesh: Mesh<Geometry, Shader>;
  private readonly tinyMesh: Mesh<Geometry, Shader>;
  private readonly filmGeometry: Geometry;
  private readonly tinyGeometry: Geometry;
  private readonly tinyBuffer: Buffer;
  private readonly tinyData = new Float32Array(MAX_TINY * 4 * FLOATS_PER_VERTEX);
  private readonly blobs: Record<'A' | 'T' | 'B', BlobUniforms> = {
    A: this.newBlob(),
    T: this.newBlob(),
    B: this.newBlob(),
  };
  private readonly k = vec4();
  private readonly wall = vec4();
  private readonly bands = vec4();
  private readonly look = vec4();
  private readonly snap = vec4();
  private readonly view = vec4();
  private readonly rimA = vec4();
  private readonly rimB = vec4();
  private background: TextureSource | null = null;
  private strip: LoadedPicture | null = null;
  private scene: JourneyScene | null = null;
  private lastView = '';
  private destroyed = false;

  constructor(private readonly resolution: () => number) {
    const veil = new Float32Array([
      VEIL.colour[0] * VEIL.alpha,
      VEIL.colour[1] * VEIL.alpha,
      VEIL.colour[2] * VEIL.alpha,
      VEIL.alpha,
    ]);
    const group: Record<string, { value: Float32Array; type: 'vec4<f32>' }> = {
      uView: { value: this.view, type: 'vec4<f32>' },
      uK: { value: this.k, type: 'vec4<f32>' },
      uWall: { value: this.wall, type: 'vec4<f32>' },
      uBands: { value: this.bands, type: 'vec4<f32>' },
      uVeil: { value: veil, type: 'vec4<f32>' },
      uLook: { value: this.look, type: 'vec4<f32>' },
      uSnap: { value: this.snap, type: 'vec4<f32>' },
      uRimA: { value: this.rimA, type: 'vec4<f32>' },
      uRimB: { value: this.rimB, type: 'vec4<f32>' },
    };
    for (const [name, blob] of [
      ['A', this.blobs.A],
      ['T', this.blobs.T],
      ['B', this.blobs.B],
    ] as const) {
      group[`uC${name}`] = { value: blob.c, type: 'vec4<f32>' };
      group[`uM${name}0`] = { value: blob.m0, type: 'vec4<f32>' };
      group[`uM${name}1`] = { value: blob.m1, type: 'vec4<f32>' };
      group[`uB${name}`] = { value: blob.bump, type: 'vec4<f32>' };
      group[`uRD${name}`] = { value: blob.rd, type: 'vec4<f32>' };
      group[`uRP${name}`] = { value: blob.rp, type: 'vec4<f32>' };
    }
    this.shader = new Shader({
      glProgram: GlProgram.from({
        vertex: JOURNEY_VERTEX,
        fragment: JOURNEY_FRAGMENT,
        name: 'photoreal-journey-film',
        preferredVertexPrecision: 'highp',
        preferredFragmentPrecision: 'highp',
      }),
      resources: {
        uStrip: Texture.EMPTY.source as TextureSource,
        uBg: Texture.EMPTY.source as TextureSource,
        journeyUniforms: group,
      },
    });
    this.filmGeometry = new Geometry({
      attributes: { aPosition: [0, 0, 1, 0, 1, 1, 0, 1] },
      indexBuffer: [0, 1, 2, 0, 2, 3],
    });
    this.filmMesh = new Mesh({ geometry: this.filmGeometry, shader: this.shader });
    this.filmMesh.visible = false;

    const indices: number[] = [];
    for (let i = 0; i < MAX_TINY; i++) {
      const v = i * 4;
      indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
    this.tinyBuffer = new Buffer({
      data: this.tinyData,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
      shrinkToFit: false,
    });
    const stride = FLOATS_PER_VERTEX * 4;
    this.tinyGeometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.tinyBuffer, format: 'float32x2', stride, offset: 0 },
        aCircle: { buffer: this.tinyBuffer, format: 'float32x4', stride, offset: 8 },
      },
      indexBuffer: indices,
    });
    this.tinyShader = new Shader({
      glProgram: GlProgram.from({
        vertex: TINY_VERTEX,
        fragment: TINY_FRAGMENT,
        name: 'photoreal-journey-tiny',
        preferredVertexPrecision: 'highp',
        preferredFragmentPrecision: 'highp',
      }),
      resources: {
        uStrip: Texture.EMPTY.source as TextureSource,
        tinyUniforms: { uVeil: { value: veil, type: 'vec4<f32>' } },
      },
    });
    this.tinyMesh = new Mesh({ geometry: this.tinyGeometry, shader: this.tinyShader });
    this.tinyMesh.visible = false;
    this.root.addChild(this.filmMesh, this.tinyMesh);
    this.root.visible = false;
  }

  private newBlob(): BlobUniforms {
    return { c: vec4(), m0: vec4(), m1: vec4(), bump: vec4(), rd: vec4(), rp: vec4() };
  }

  /** The arena film's strip, shared with `ArenaFilm` (which owns it). */
  setStrip(strip: LoadedPicture) {
    this.strip = strip;
    this.shader.resources.uStrip = strip.source as TextureSource;
    this.tinyShader.resources.uStrip = strip.source as TextureSource;
  }

  get ready() {
    return this.strip !== null && this.scene !== null;
  }

  /** Once per draw, the scene the film lenses and the view it covers. */
  setScene(scene: JourneyScene) {
    this.scene = scene;
    if (scene.background !== this.background) {
      this.background = scene.background;
      this.shader.resources.uBg = scene.background;
    }
    this.view.set([scene.rootX, scene.rootY, scene.width, scene.height]);
    const key = `${scene.rootX},${scene.rootY},${scene.width},${scene.height}`;
    if (key === this.lastView) return;
    this.lastView = key;
    const x0 = -scene.rootX - VIEW_MARGIN,
      y0 = -scene.rootY - VIEW_MARGIN,
      x1 = scene.width - scene.rootX + VIEW_MARGIN,
      y1 = scene.height - scene.rootY + VIEW_MARGIN;
    const positions = this.filmGeometry.getBuffer('aPosition');
    (positions.data as Float32Array).set([x0, y0, x1, y0, x1, y1, x0, y1]);
    positions.update();
  }

  private writeBlob(into: BlobUniforms, blob: JourneyBlob) {
    const bent =
      blob.modes.some((m) => m !== 0) ||
      blob.bump[2] !== 0 ||
      (blob.ripple[2] !== 0 && blob.ripple[1] < 99);
    into.c.set([blob.x, blob.y, blob.r, !blob.on ? 0 : bent ? 2 : 1]);
    into.m0.set(blob.modes.slice(0, 4));
    into.m1.set(blob.modes.slice(4, 8));
    const [bumpAngle, bumpWidth, bumpAmp] = blob.bump;
    into.bump.set([Math.cos(bumpAngle), Math.sin(bumpAngle), Math.max(bumpWidth, 1e-3), bumpAmp]);
    const [angle, age, amp, speed] = blob.ripple;
    if (amp !== 0 && age < 99) {
      const turn = speed * age;
      into.rd.set([
        Math.cos(angle + turn),
        Math.sin(angle + turn),
        Math.cos(angle - turn),
        Math.sin(angle - turn),
      ]);
      into.rp.set([
        amp * Math.exp(-age * 1.4),
        (2.6 / blob.rippleK) * (1 + age * 1.2),
        blob.rippleK,
        0,
      ]);
    } else into.rp.set([0, 1, 1, 0]);
  }

  /**
   * Draws this frame's journey, or hides the layer. Returns the fields the arena film must leave out
   * (empty when the journey is off, or when only its tiny bubbles are left).
   */
  update(
    world: JourneyWorld,
    places: readonly JourneyPlacement[],
    avatar: { x: number; y: number; scale: number },
    alpha: number,
    efficient: boolean,
    force: boolean,
    /** The arenas' light, as the arena film gets it. */
    light: ArenaLight,
  ): { hidden: ReadonlySet<Field>; draw: JourneyDraw | null } {
    const none = { hidden: new Set<Field>(), draw: null };
    if (this.destroyed || !this.ready) {
      this.root.visible = false;
      return none;
    }
    const draw = this.track.update(world, places, avatar, alpha, efficient, force);
    if (!draw || !draw.shapes.active) {
      this.root.visible = false;
      return none;
    }
    const { shapes } = draw;
    this.root.visible = true;
    // The films: while they bend; once they are circles again the arena film draws them.
    const film = !shapes.tail;
    this.filmMesh.visible = film;
    if (film) {
      this.writeBlob(this.blobs.A, shapes.a);
      this.writeBlob(this.blobs.T, shapes.t);
      this.writeBlob(this.blobs.B, shapes.b);
      this.k.set([shapes.neckK, shapes.joinK, shapes.wall[0], shapes.wall[1]]);
      // The gradient correction only where something bends: with plain circles the result is the
      // arena film's own (spec: pixel for pixel).
      const weight = Math.min(1, shapes.deform / 1.5);
      const bandA = ARENA_FILM_BAND * draw.scaleA,
        bandB = ARENA_FILM_BAND * draw.scaleB;
      const own = Math.max(MIN_OWN_BAND, (bandA * draw.rb) / draw.a.r);
      this.wall.set([shapes.wall[2], weight, shapes.spin, draw.rb / 164]);
      this.bands.set([bandA, own, bandB, draw.alpha]);
      // Lens on, the film's stretch (thins and shimmers), and the step counter as the shimmer's phase.
      this.look.set([
        this.scene?.lens && !efficient ? 1 : 0,
        efficient ? 0 : shapes.stretch,
        draw.age,
        0,
      ]);
      this.snap.set([shapes.snap[0], shapes.snap[1], shapes.snap[2], 0.9 * draw.rb]);
      writeRim(this.rimA, draw.fieldA, light);
      writeRim(this.rimB, draw.fieldB ?? draw.fieldA, light);
      const uniforms = this.shader.resources.journeyUniforms;
      uniforms.update();
    }
    // Tiny bubbles: world coordinates, rebuilt each frame.
    const count = shapes.tiny.length;
    const margin = 2 / Math.max(this.resolution(), 1);
    const data = this.tinyData;
    for (let i = 0; i < MAX_TINY; i++) {
      const bubble = i < count ? shapes.tiny[i]! : null;
      for (let corner = 0; corner < 4; corner++) {
        const o = (i * 4 + corner) * FLOATS_PER_VERTEX;
        if (!bubble) {
          data.fill(0, o, o + FLOATS_PER_VERTEX);
          continue;
        }
        const sx = corner === 0 || corner === 3 ? -1 : 1,
          sy = corner < 2 ? -1 : 1;
        const reach = bubble.r + margin;
        data[o] = bubble.x + sx * reach;
        data[o + 1] = bubble.y + sy * reach;
        data[o + 2] = bubble.x;
        data[o + 3] = bubble.y;
        data[o + 4] = bubble.r;
        data[o + 5] = bubble.alpha;
      }
    }
    this.tinyMesh.visible = count > 0;
    if (count > 0) this.tinyBuffer.update();
    return { hidden: new Set(film ? draw.hidden : []), draw };
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.root.destroy({ children: true });
    this.shader.destroy();
    this.tinyShader.destroy();
    this.filmGeometry.destroy(true);
    this.tinyGeometry.destroy(true);
    this.tinyBuffer.destroy();
  }
}
