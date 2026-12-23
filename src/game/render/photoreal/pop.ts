// Popping (docs/photoreal-test-spec.md section 5, package 6; decisions 212 and 255). Render only:
// the rules decide what is hidden, this shows it. Per tank (by uid) it compares the bubbles of this
// draw with those of the last:
//   a bubble that is gone pops at its last place (a "ghost" kept in the list for a moment);
//   a bubble that comes back regrows (fade and swell).
// Enemies: `degradeTank` hides and shows parts, the circle list loses and regains them. Seeker
// carrier 4013: its bubble pops and the gun falls loose. The player's tank has all its bubbles in
// the rules; here a bubble is taken out of its list by the life (`playerPopped`, spec section 5).
//
// A pop has weight (decision 255): the film stretches and thins for `STRETCH_MS`, a hole opens at
// one point (the hit side when a dent says it, else seeded) and the film tears back across the
// bubble in `TEAR_MS` with a bright curled edge, then droplets and a few tiny bubbles fly
// (`pop-droplets.ts`) and the neighbours are pushed. The film shader gets the state as four numbers
// per bubble (stretch, tear progress, tear angle in the layer, spare).
//
// Reduced motion: a pop is a fade, no fx. Efficiency Mode: the same pop with fewer droplets that do
// not break up and fade fast; at most 12 tiny bubbles. No Pixi and no DOM here, and nothing from
// `simulation/`.

import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_FIRST_GUN_TYPE,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
  type FilmTank,
  type GunRings,
} from '../tank-film-hook';
import { bubbleSeed, tintOf } from './film-data';
import { fixedGunRadius } from './gun-rest';
import { LOOSE_KICK, LOOSE_SPIN, PopFx, rng } from './pop-droplets';

/** The film stretches and thins this long before it tears (render ms). */
export const STRETCH_MS = 85;
/** The tear crosses a small bubble in about this long, a big one in `TEAR_MAX_MS` (see `tearMsFor`). */
export const TEAR_MS = 60;
export const TEAR_MAX_MS = 130;
/** The longest a pop's film lasts (stretch and the longest tear). */
export const POP_MS = STRETCH_MS + TEAR_MAX_MS;

/** How long the tear takes to cross a bubble of `r` layer px: longer for a big one, readable at 60 fps. */
export function tearMsFor(r: number): number {
  return Math.max(TEAR_MS, Math.min(TEAR_MAX_MS, 55 + 1.7 * r));
}
/** A reduced-motion pop: a fade of this length. */
export const FADE_MS = 240;
/** A neighbour's swell into a popped bubble's gap lasts this long (render ms), from the tear's start. */
export const NUDGE_MS = 420;
/** A bubble that comes back grows for this long. */
export const REGROW_MS = 300;
/** The bubble swells by this much before it breaks. */
export const STRETCH_SWELL = 0.06;
/** A regrowing bubble starts at this share of its radius. */
export const GROW_FROM = 0.55;
/** The seeker carrier: its gun is lost for good and falls loose. */
export const LOOSE_TYPE = 4013;
/** Floats per circle of pop state: stretch, tear, tear angle (layer), spare. */
export const POP_FLOATS = 4;
/** A one-bubble tank trembles and thins below this share of its life. */
export const TREMBLE_BELOW = 0.5;

export type PopMode = 'full' | 'efficient' | 'fade';

const TAU = Math.PI * 2;

const smooth01 = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/**
 * How many of a player's `bubbles` (body bubbles, never a gun's) are popped at `life` of `maxLife`:
 * `floor((1 - life/maxLife) * (bubbles - 1))`, so the last bubble never pops. A hair is added
 * before the floor so 10% lost of 11 bubbles is 1, not 0.99999.
 */
export function playerPopped(life: number, maxLife: number, bubbles: number): number {
  if (!(maxLife > 0) || bubbles < 2 || !Number.isFinite(life)) return 0;
  const lost = Math.max(0, Math.min(1, 1 - life / maxLife));
  return Math.min(bubbles - 1, Math.floor(lost * (bubbles - 1) + 1e-9));
}

/** 0 at half life and above, up to 1 at no life: how thin and shaky a one-bubble tank is. */
export function tremble(life: number, maxLife: number): number {
  if (!(maxLife > 0) || !Number.isFinite(life)) return 0;
  const share = Math.max(0, Math.min(1, life / maxLife));
  return share >= TREMBLE_BELOW ? 0 : 1 - share / TREMBLE_BELOW;
}

/** The pop mode of the film's motion rules: reduced motion fades, Efficiency Mode is the light pop. */
export function popModeOf(wobble: boolean, dent: boolean): PopMode {
  if (!dent) return 'fade';
  return wobble ? 'full' : 'efficient';
}

/** The key of a bubble in a tank's list: its part and its place among that part's bubbles. */
const keyOf = (part: number, ordinal: number) => part * 16 + Math.min(ordinal, 15);

/**
 * The order a player's bubbles pop in, as keys: outermost first (distance of the centre from the
 * tank's centre), ties by part index, then by place in the list. Gun bubbles are left out.
 */
export function popOrder(circles: Float64Array, count: number): number[] {
  const items: { key: number; d: number; part: number; at: number }[] = [];
  let last = -1,
    ordinal = 0;
  for (let i = 0; i < count; i++) {
    const o = i * FILM_STRIDE,
      part = circles[o + FILM_PART]!;
    ordinal = part === last ? ordinal + 1 : 0;
    last = part;
    if (circles[o + FILM_TYPE]! >= FILM_FIRST_GUN_TYPE) continue;
    items.push({
      key: keyOf(part, ordinal),
      d: Math.round(Math.hypot(circles[o + FILM_X]!, circles[o + FILM_Y]!) * 1000),
      part,
      at: i,
    });
  }
  items.sort((a, b) => b.d - a.d || a.part - b.part || a.at - b.at);
  return items.map((it) => it.key);
}

interface Ghost {
  key: number;
  x: number;
  y: number;
  r: number;
  part: number;
  type: number;
  angle: number;
  alpha: number;
  t0: number;
  /** Where the tear opens, in the tank's frame. */
  tear: number;
  /** How long the tear takes (ms), by the bubble's size. */
  tearMs: number;
}

/** A push on the bubbles of a part next to a popped one, in the tank's frame (see `impulse`). */
export interface PopPush {
  uid: number;
  part: number;
  dx: number;
  dy: number;
  swell: number;
}

/** What `apply` gives back: the list to draw, and the pop state per circle. */
export interface Popped {
  circles: Float64Array;
  /** All circles, ghosts too. */
  count: number;
  /**
   * The first `shown` circles are the tank as the rules have it (plus popping body bubbles): what the
   * gun layers (rings, collars, live guns) get. The ghost of a gun bubble comes after them.
   */
  shown: number;
  /** `POP_FLOATS` per circle, or null when nothing pops or grows. */
  pop: Float32Array | null;
}

class TankPopState {
  frame = -9;
  keys = new Int32Array(16);
  data = new Float64Array(16 * FILM_STRIDE);
  n = 0;
  /** Key to place in `data` of the last draw's visible bubbles. */
  indexMap = new Map<number, number>();
  hidden = new Set<number>();
  prevHidden = new Set<number>();
  order: number[] = [];
  sig = NaN;
  ghosts: Ghost[] = [];
  grows = new Map<number, number>();
  /** Neighbours of a pop that swell into its gap once: part to start time and size. */
  nudges = new Map<number, { t0: number; amp: number }>();
  out = new Float64Array(16 * FILM_STRIDE);
  pop = new Float32Array(16 * POP_FLOATS);
  lastNow = NaN;
  tx = NaN;
  ty = NaN;
  vx = 0;
  vy = 0;
}

export class PopSystem {
  readonly fx = new PopFx();
  /** The pushes of the last `apply`, `pushCount` of them. */
  readonly pushes: PopPush[] = [];
  pushCount = 0;
  /** Pops started, for tests and the readout. */
  popsStarted = 0;
  regrowsStarted = 0;
  private frame = 0;
  private lastNow = NaN;
  private readonly states = new Map<number, TankPopState>();
  private readonly seen = new Map<number, number>();
  private readonly result: Popped = { circles: new Float64Array(0), count: 0, shown: 0, pop: null };
  private readonly cur = new Set<number>();
  private readonly curParts = new Set<number>();
  private readonly prevParts = new Set<number>();
  private cursor = new Int32Array(16);

  /** Once per draw, before the tanks: moves the droplets and tiny bubbles on. */
  beginFrame(now: number) {
    this.frame++;
    const u = Number.isNaN(this.lastNow)
      ? 0
      : Math.min(Math.max((now - this.lastNow) / (1000 / 60), 0), 3);
    this.lastNow = now;
    this.fx.step(u);
    if (this.frame % 240 === 0)
      for (const [uid, at] of this.seen)
        if (at < this.frame - 240) {
          this.seen.delete(uid);
          this.states.delete(uid);
        }
  }

  /** Forgets every tank and everything in flight (the film was turned off). */
  clear() {
    this.states.clear();
    this.seen.clear();
    this.fx.clear();
  }

  /** Forgets one tank: its bubbles were changed by hand, so what changed is no pop. */
  forget(uid: number) {
    this.states.delete(uid);
    this.seen.delete(uid);
  }

  /** How many tanks have a state. */
  get tankCount(): number {
    return this.states.size;
  }

  /** How many ghosts (popping bubbles) a tank has now. */
  ghostsOf(uid: number): number {
    return this.states.get(uid)?.ghosts.length ?? 0;
  }

  /**
   * One tank's list of this draw (`circles`, `count`, in the tank's frame, `FILM_STRIDE` numbers
   * each) turned into the list to draw. `hit(part)` gives the angle (tank frame) of a recent dent
   * of the part, or NaN. Does not change `circles`.
   */
  apply(
    tank: FilmTank,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    now: number,
    mode: PopMode,
    hit: ((part: number) => number) | null = null,
    rings?: GunRings,
  ): Popped {
    this.pushCount = 0;
    let st = this.states.get(tank.uid);
    if (!st) this.states.set(tank.uid, (st = new TankPopState()));
    this.seen.set(tank.uid, this.frame);
    const continuous = st.frame === this.frame - 1;
    const rotation = Math.atan2(matrix.b, matrix.a),
      scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));

    // The tank's pace in the layer, px per 60 Hz frame (the droplets start with it).
    if (continuous && !Number.isNaN(st.tx)) {
      const u = Math.min(Math.max((now - st.lastNow) / (1000 / 60), 0.25), 3);
      st.vx = (matrix.tx - st.tx) / u;
      st.vy = (matrix.ty - st.ty) / u;
    } else {
      st.vx = st.vy = 0;
    }
    st.lastNow = now;
    st.tx = matrix.tx;
    st.ty = matrix.ty;

    if (this.cursor.length < count) this.cursor = new Int32Array(count * 2);
    const keys = this.cursor;
    let last = -1,
      ordinal = 0,
      bodies = 0,
      sig = count;
    for (let i = 0; i < count; i++) {
      const o = i * FILM_STRIDE,
        part = circles[o + FILM_PART]!;
      ordinal = part === last ? ordinal + 1 : 0;
      last = part;
      keys[i] = keyOf(part, ordinal);
      if (circles[o + FILM_TYPE]! < FILM_FIRST_GUN_TYPE) bodies++;
      sig = (sig * 31 + keys[i]! * 7 + circles[o + FILM_TYPE]!) % 2147483647;
    }

    // The player's bubbles popped by the life (visual only).
    const hidden = st.hidden;
    hidden.clear();
    let thin = 0;
    if (tank.side === 'player' && tank.life !== undefined && tank.maxLife !== undefined) {
      const n = playerPopped(tank.life, tank.maxLife, bodies);
      if (n > 0) {
        if (st.sig !== sig) {
          st.order = popOrder(circles, count);
          st.sig = sig;
        }
        for (let k = 0; k < n && k < st.order.length; k++) hidden.add(st.order[k]!);
      } else if (bodies === 1) thin = tremble(tank.life, tank.maxLife);
    }

    // What is visible now.
    const cur = this.cur,
      curParts = this.curParts;
    cur.clear();
    curParts.clear();
    let shownBodies = 0;
    for (let i = 0; i < count; i++) {
      if (hidden.has(keys[i]!)) continue;
      cur.add(keys[i]!);
      curParts.add(circles[i * FILM_STRIDE + FILM_PART]!);
      shownBodies++;
    }

    // Changes against the last draw.
    if (continuous) {
      const prevParts = this.prevParts;
      prevParts.clear();
      for (let p = 0; p < st.n; p++) prevParts.add(st.data[p * FILM_STRIDE + FILM_PART]!);
      for (let p = 0; p < st.n; p++) {
        const key = st.keys[p]!,
          o = p * FILM_STRIDE,
          part = st.data[o + FILM_PART]!;
        if (cur.has(key)) continue;
        if (hidden.has(key) || !curParts.has(part)) {
          this.startPop(
            tank,
            st,
            matrix,
            scale,
            rotation,
            o,
            key,
            now,
            mode,
            hit,
            rings,
            circles,
            count,
            keys,
            hidden,
          );
        }
      }
      for (let i = 0; i < count; i++) {
        const key = keys[i]!,
          part = circles[i * FILM_STRIDE + FILM_PART]!;
        if (hidden.has(key) || st.indexMap.has(key)) continue;
        if (st.prevHidden.has(key) || !prevParts.has(part)) {
          st.grows.set(key, now);
          st.ghosts = st.ghosts.filter((g) => g.key !== key);
          this.regrowsStarted++;
        }
      }
    }

    // The list to draw: the visible bubbles, the ghosts of body bubbles in their part's place, the
    // ghosts of gun bubbles at the end.
    st.ghosts = st.ghosts.filter(
      (g) => now - g.t0 < (mode === 'fade' ? FADE_MS : STRETCH_MS + g.tearMs) && now >= g.t0,
    );
    const bodyGhosts = st.ghosts
        .filter((g) => g.type < FILM_FIRST_GUN_TYPE)
        .sort((a, b) => a.part - b.part),
      gunGhosts = st.ghosts.filter((g) => g.type >= FILM_FIRST_GUN_TYPE);
    const total = shownBodies + st.ghosts.length;
    if (total * FILM_STRIDE > st.out.length) {
      st.out = new Float64Array(Math.max(total, (st.out.length / FILM_STRIDE) * 2) * FILM_STRIDE);
      st.pop = new Float32Array((st.out.length / FILM_STRIDE) * POP_FLOATS);
    }
    const out = st.out,
      pop = st.pop;
    let w = 0,
      g = 0,
      any = false;
    const writeGhost = (gh: Ghost) => {
      const o = w * FILM_STRIDE,
        p = w * POP_FLOATS,
        age = now - gh.t0;
      out[o + FILM_X] = gh.x;
      out[o + FILM_Y] = gh.y;
      out[o + FILM_R] = gh.r;
      out[o + FILM_PART] = gh.part;
      out[o + FILM_TYPE] = gh.type;
      out[o + FILM_ANGLE] = gh.angle;
      out[o + FILM_ALPHA] = gh.alpha;
      pop[p] = pop[p + 1] = pop[p + 2] = pop[p + 3] = 0;
      if (mode === 'fade') {
        out[o + FILM_ALPHA] = gh.alpha * (1 - smooth01(age / FADE_MS));
      } else {
        const stretch = smooth01(age / STRETCH_MS),
          tear = age < STRETCH_MS ? 0 : smooth01((age - STRETCH_MS) / gh.tearMs);
        out[o + FILM_R] = gh.r * (1 + STRETCH_SWELL * stretch);
        pop[p] = stretch;
        pop[p + 1] = tear;
        pop[p + 2] = gh.tear + rotation;
        any = true;
      }
      w++;
    };
    for (let i = 0; i < count; i++) {
      const key = keys[i]!;
      if (hidden.has(key)) continue;
      const part = circles[i * FILM_STRIDE + FILM_PART]!;
      while (g < bodyGhosts.length && bodyGhosts[g]!.part < part) writeGhost(bodyGhosts[g++]!);
      const o = w * FILM_STRIDE,
        p = w * POP_FLOATS;
      for (let k = 0; k < FILM_STRIDE; k++) out[o + k] = circles[i * FILM_STRIDE + k]!;
      pop[p] = pop[p + 1] = pop[p + 2] = pop[p + 3] = 0;
      const nudge = st.nudges.get(part);
      if (nudge !== undefined) {
        const q = (now - nudge.t0) / NUDGE_MS;
        if (q >= 1) st.nudges.delete(part);
        else if (q > 0 && mode !== 'fade')
          out[o + FILM_R] =
            out[o + FILM_R]! *
            (1 + nudge.amp * 1.8 * Math.sin(1.5 * Math.PI * q) * Math.pow(1 - q, 1.5));
      }
      const born = st.grows.get(key);
      if (born !== undefined) {
        const q = (now - born) / REGROW_MS;
        if (q >= 1 || q < 0) st.grows.delete(key);
        else if (mode === 'fade') out[o + FILM_ALPHA] = out[o + FILM_ALPHA]! * smooth01(q);
        else {
          // Fades in fast, swells past its size a little and settles.
          const swell =
            GROW_FROM + (1 - GROW_FROM) * smooth01(q) + 0.07 * Math.sin(Math.PI * q) * (1 - q);
          out[o + FILM_R] = out[o + FILM_R]! * swell;
          out[o + FILM_ALPHA] = out[o + FILM_ALPHA]! * smooth01(q * 2.2);
        }
      }
      if (thin > 0) {
        // One bubble, below half life: it thins (the film's rim brightens) and trembles.
        pop[p] = thin * 0.55;
        any = true;
        if (mode !== 'fade') {
          const r = out[o + FILM_R]!,
            seed = bubbleSeed(tank.uid, 0) * 6.28;
          out[o + FILM_X] =
            out[o + FILM_X]! +
            (Math.sin(now * 0.061 + seed) + 0.6 * Math.sin(now * 0.113)) * 0.02 * r * thin;
          out[o + FILM_Y] =
            out[o + FILM_Y]! +
            (Math.cos(now * 0.057 + seed) + 0.6 * Math.sin(now * 0.097)) * 0.02 * r * thin;
        }
      }
      w++;
    }
    while (g < bodyGhosts.length) writeGhost(bodyGhosts[g++]!);
    const shown = w;
    for (const gh of gunGhosts) writeGhost(gh);

    // Keep this draw as the last.
    if (count * FILM_STRIDE > st.data.length) {
      st.data = new Float64Array(count * FILM_STRIDE * 2);
      st.keys = new Int32Array(count * 2);
    }
    st.n = 0;
    st.indexMap.clear();
    for (let i = 0; i < count; i++) {
      if (hidden.has(keys[i]!)) continue;
      for (let k = 0; k < FILM_STRIDE; k++)
        st.data[st.n * FILM_STRIDE + k] = circles[i * FILM_STRIDE + k]!;
      st.keys[st.n] = keys[i]!;
      st.indexMap.set(keys[i]!, st.n);
      st.n++;
    }
    st.prevHidden.clear();
    for (const k of hidden) st.prevHidden.add(k);
    st.frame = this.frame;

    const result = this.result;
    result.circles = out;
    result.count = w;
    result.shown = shown;
    result.pop = any ? pop : null;
    return result;
  }

  private startPop(
    tank: FilmTank,
    st: TankPopState,
    matrix: FilmMatrix,
    scale: number,
    rotation: number,
    o: number,
    key: number,
    now: number,
    mode: PopMode,
    hit: ((part: number) => number) | null,
    rings: GunRings | undefined,
    circles: Float64Array,
    count: number,
    keys: Int32Array,
    hidden: Set<number>,
  ) {
    const d = st.data,
      part = d[o + FILM_PART]!,
      x = d[o + FILM_X]!,
      y = d[o + FILM_Y]!,
      r = d[o + FILM_R]!,
      type = d[o + FILM_TYPE]!,
      angle = d[o + FILM_ANGLE]!,
      seed = bubbleSeed(tank.uid, key) + this.popsStarted * 0.137;
    // Where the tear opens: the side of the last hit when a dent says it, else seeded.
    const hitAngle = hit ? hit(part) : NaN,
      tear = Number.isFinite(hitAngle) ? hitAngle : rng(seed)() * TAU;
    st.ghosts = st.ghosts.filter((g) => g.key !== key);
    st.grows.delete(key);
    st.ghosts.push({
      key,
      x,
      y,
      r,
      part,
      type,
      angle,
      alpha: d[o + FILM_ALPHA]!,
      t0: now,
      tear,
      tearMs: tearMsFor(r * scale),
    });
    this.popsStarted++;
    if (mode === 'fade') return;
    const lx = matrix.a * x + matrix.c * y + matrix.tx,
      ly = matrix.b * x + matrix.d * y + matrix.ty,
      layerR = r * scale;
    this.fx.spawnPop({
      x: lx,
      y: ly,
      r: layerR,
      vx: st.vx,
      vy: st.vy,
      angle: tear + rotation,
      tint: tintOf(tank),
      seed,
      mode,
      startMs: STRETCH_MS,
      tearMs: tearMsFor(layerR),
    });
    if (type === LOOSE_TYPE) {
      const rand = rng(seed + 0.5);
      this.fx.spawnLoose({
        x: lx,
        y: ly,
        // A small kick away from the tear's origin and a quick turn at the pop, then it sinks.
        vx: st.vx * 0.6 + Math.cos(rotation + tear + Math.PI) * LOOSE_KICK * (0.8 + 0.4 * rand()),
        vy: st.vy * 0.6 + Math.sin(rotation + tear + Math.PI) * LOOSE_KICK * 0.8 + 0.12,
        heading: rotation + angle,
        spin: LOOSE_SPIN * (0.8 + 0.4 * rand()) * (rand() < 0.5 ? -1 : 1),
        r: layerR,
        // The same size the gun had on the tank (decision 227), so it does not jump when it falls.
        gunR:
          fixedGunRadius(
            type,
            (tank as { design?: { parts?: { scale?: number }[] } }).design?.parts?.[part]?.scale,
            r,
          ) * scale,
        type,
        side: tank.side === 'enemy' ? 1 : 0,
        rings,
      });
    }
    // The neighbours are pushed away from the popped centre, harder for a bigger bubble.
    const strength = 0.25 + 0.4 * smooth01((layerR - 6) / 40),
      amp = 0.04 + 0.05 * smooth01((layerR - 6) / 40),
      pushed = new Set<number>();
    for (let i = 0; i < count; i++) {
      if (hidden.has(keys[i]!) || keys[i]! === key) continue;
      const q = i * FILM_STRIDE,
        npart = circles[q + FILM_PART]!;
      if (npart === part || pushed.has(npart)) continue;
      const dx = circles[q + FILM_X]! - x,
        dy = circles[q + FILM_Y]! - y,
        dist = Math.hypot(dx, dy);
      if (dist > r + circles[q + FILM_R]! + 2 || dist < 1e-6) continue;
      pushed.add(npart);
      // It swells into the gap the popped bubble leaves, once, as the film tears back.
      st.nudges.set(npart, { t0: now + STRETCH_MS, amp });
      const k = this.pushCount++;
      const push = (this.pushes[k] ??= { uid: 0, part: 0, dx: 0, dy: 0, swell: 0 });
      push.uid = tank.uid;
      push.part = npart;
      push.dx = (dx / dist) * strength;
      push.dy = (dy / dist) * strength;
      push.swell = 0.45;
    }
  }
}
