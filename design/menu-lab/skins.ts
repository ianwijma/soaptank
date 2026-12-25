// Every part of the kit is ONE bubble, stretched to the shape it needs: a pill, a panel, a tube with
// liquid in it. That is also what keeps the kit apart from the tanks, which are lumps of many small,
// clear bubbles with a blue or red line. A kit part is smooth and dark, or full of colour, with a pale edge.
//
// Each part gets a small canvas behind its content, so stacking, clipping and moving are the page's
// own work. One hidden WebGL canvas paints them all.
import { FILM, makeProgram } from './film';
import { CLEAR, LIQUID, SMOKED, type Colour, type Look } from './looks';

/** What gets a skin. A new part of the kit only has to match one of these. */
const PARTS =
  '.panel, .pill, .back, .chip, .tag, .toggle, .seg, .field, .jar, .bub:not(.cell), .map, .health, .meter u, .guns u, .tiers i, .range, #toast';
/** Room round a part for its bow, its wobble and its soft edge. */
const EDGE = 20;

interface Skin {
  node: HTMLElement;
  canvas: HTMLCanvasElement;
  place: Element | null;
  w: number;
  h: number;
  seed: number;
  lit: number;
  /** The wobble: a spring that a touch sets off. */
  sway: number;
  speed: number;
  was: string;
  /** The share of a tube that is full, or the place of what slides in it, with its own spring. */
  value: number;
  valueSpeed: number;
  width: number;
  /** The value at the last look, to see that a slider moved. */
  shown: number;
  drawn: boolean;
}

const VERTEX = `#version 300 es
uniform vec2 size; out vec2 at;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = (corner - .5) * size;
  gl_Position = vec4(corner.x * 2. - 1., 1. - corner.y * 2., 0., 1.);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 halfs, bow; uniform float corner, unit, time, seed, lit, warm;
uniform vec4 inner, outer, sunInner, sunOuter; uniform vec3 glow;
uniform vec3 fill; uniform vec4 liquid;   // from, to, whether it stands up; colour and cover
uniform vec4 knob; uniform vec2 knobKind; // middle, half size; whether there is one, whether it is sun
in vec2 at; out vec4 colour;
${FILM}
const float px = .75;
float inside(vec2 p, vec2 h, float r) {
  vec2 q = abs(p) - h + r;
  return r - length(max(q, 0.)) - min(max(q.x, q.y), 0.);
}
float turnOf(vec2 p, vec2 h, float r) {
  vec2 v = p - clamp(p, r - h, h - r);
  return atan(v.y, v.x + 1e-4);
}
vec4 mixed(vec4 a, vec4 b, float t) { vec4 c = mix(a, b, t); return vec4(c.rgb * c.a, c.a); }
void main() {
  vec2 p = at, h = halfs, f = clamp(p / h, -1., 1.);
  h += bow * (1. - f.yx * f.yx);
  float r = min(corner, min(h.x, h.y)), d = inside(p, h, r), d1 = d - .4 * unit;
  if (d < -7. * unit && knobKind.x < .5) { colour = vec4(0.); return; }
  float turn = turnOf(p, h, r), along = (p.x - p.y) / (90. * unit);
  vec4 seen = over(vec4(0.), vec3(.01, .1, .15), .42 * smoothstep(-6. * unit, 0., d));

  vec4 body = mixed(outer, inner, smoothstep(0., r * .9, d1));
  // Light that went through comes out bright at the lower right.
  body.rgb += body.a * glow * .06 * smoothstep(.1, 1.3, f.x * .35 + f.y * .8) * exp(-d1 / (r * .6));

  if (liquid.a > 0.) {
    vec2 q = fill.z > .5 ? vec2(-p.y, p.x) : p, room = (fill.z > .5 ? h.yx : h) - 2.6 * unit;
    float end = fill.y + sin(time * 1.7 + seed + q.y * .3 / unit) * .6 * unit;
    vec2 lh = vec2(max((end - fill.x) * .5, 0.), room.y);
    vec2 lp = q - vec2((end + fill.x) * .5, 0.);
    float lr = min(lh.x, lh.y), ld = inside(lp, lh, lr);
    vec3 c = mix(liquid.rgb * .72, liquid.rgb, smoothstep(0., lr * .8, ld));
    c = mix(c, vec3(1.), .5 * (1. - smoothstep(.0, .34, abs(p.y / h.y + .42))) * (fill.z > .5 ? .0 : 1.));
    c += .22 * smoothstep(.45, 1., p.y / h.y);
    // Small bubbles that travel with it.
    if (room.y > 5. * unit) for (int i = 0; i < 7; i++) {
      float n = float(i), go = fract(n * .381 + seed + time * (.018 + .006 * mod(n, 3.)));
      vec2 m = vec2(mix(fill.x, end, go), (fract(n * .618) - .5) * room.y * 1.2);
      float s = (1. + mod(n, 3.) * .5) * unit;
      c = mix(c, vec3(1.), .5 * (1. - smoothstep(s - px, s + px, distance(q, m))));
    }
    body = over(body, c, liquid.a * smoothstep(-px, px, ld) * step(1., lh.x));
  }
  body = film(body, max(d1, 0.), r, turn, seed + along, lit, warm, unit, time);
  colour = mix(seen, body, smoothstep(-px, px, d1));

  if (knobKind.x > .5) {
    vec2 kp = p - knob.xy; float kr = min(knob.z, knob.w), kd = inside(kp, knob.zw, kr);
    colour = over(colour, vec3(0., .07, .1), .4 * smoothstep(-4. * unit, 0., kd));
    float sun = knobKind.y;
    vec4 k = mixed(mix(vec4(.62, .76, .8, .96), sunOuter, sun),
                   mix(vec4(.86, .93, .95, .95), sunInner, sun), smoothstep(0., kr * .8, kd));
    // A ball, so the light on it is a round spot; on something this small the film's own is a scratch.
    k = over(k, vec3(1.), .6 * (1. - sun) * (1. - smoothstep(.6, 1., length((kp / kr - vec2(-.34, -.4)) / vec2(.27, .2)))));
    k = over(k, vec3(1.), .4 * (1. - sun) * smoothstep(.35, .8, dot(kp / kr, vec2(.6, .75))));
    k = film(k, max(kd, 0.), kr, turnOf(kp, knob.zw, kr), seed, lit, sun * .55, unit, time);
    colour = mix(colour, k, smoothstep(-px, px, kd));
  }
}`;

const spring = (
  value: number,
  speed: number,
  goal: number,
  dt: number,
  pull: number,
  drag: number,
) => {
  const next = (speed + (goal - value) * pull * dt) * Math.exp(-drag * dt);
  return [value + next * dt, next] as const;
};
const share = (node: HTMLElement) => parseFloat(node.style.getPropertyValue('--v')) / 100;

export class Skins {
  private readonly skins = new Map<HTMLElement, Skin>();
  private readonly sheet = document.createElement('canvas');
  private readonly gl = this.sheet.getContext('webgl2', { antialias: false })!;
  private readonly at = makeProgram(this.gl, VERTEX, FRAGMENT);
  private readonly sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) this.measure(this.skins.get(target as HTMLElement));
  });
  private turn = 0;

  constructor(
    root: HTMLElement,
    /** No idle movement. */
    private readonly calm: boolean,
  ) {
    this.gl.uniform4f(this.at.sunInner!, ...SMOKED.sun.inner);
    this.gl.uniform4f(this.at.sunOuter!, ...SMOKED.sun.outer);
    this.dress(root);
    new MutationObserver(() => this.dress(root)).observe(root, { childList: true, subtree: true });
  }
  /** Gives a skin to every part that has none, and forgets parts that are gone. */
  private dress(root: HTMLElement) {
    for (const node of this.skins.keys())
      if (!node.isConnected) {
        this.sizes.unobserve(node);
        this.skins.delete(node);
      }
    for (const node of root.querySelectorAll<HTMLElement>(PARTS)) {
      if (this.skins.has(node)) continue;
      const canvas = document.createElement('canvas');
      canvas.className = 'skin';
      canvas.setAttribute('aria-hidden', 'true');
      node.prepend(canvas);
      const skin: Skin = {
        node,
        canvas,
        place: node.closest('.place'),
        w: 0,
        h: 0,
        seed: (this.skins.size * 1.7) % 6.3,
        lit: 0,
        sway: 0,
        speed: 0,
        was: '',
        value: NaN,
        valueSpeed: 0,
        width: 0,
        shown: NaN,
        drawn: false,
      };
      this.skins.set(node, skin);
      this.sizes.observe(node);
      this.measure(skin);
    }
  }
  private measure(skin?: Skin) {
    if (!skin) return;
    skin.w = skin.node.offsetWidth;
    skin.h = skin.node.offsetHeight;
    skin.drawn = false;
  }
  private lookOf({ node, place }: Skin): Look {
    const { classList: is } = node,
      on = node.getAttribute('aria-pressed') === 'true',
      looks = place?.id === 'p-game' ? CLEAR : SMOKED;
    if (is.contains('panel')) return looks.panel;
    if (is.contains('jar')) return on ? looks.chosen : looks.water;
    if (is.contains('main') || is.contains('new') || node.id === 'toast' || on) return looks.sun;
    if (is.contains('danger')) return looks.danger;
    if (is.contains('foe')) return looks.foe;
    if (node.matches('.toggle, .seg, .health, u, i, .range')) return looks.tube;
    return looks.water;
  }
  step(dt: number, now: number) {
    this.turn++;
    const due: Skin[] = [];
    let i = 0;
    for (const skin of this.skins.values()) {
      i++;
      const { node, place } = skin;
      if (!skin.w || !(place ? place.classList.contains('near') : node.classList.contains('on')))
        continue;
      const pressable = node.matches('button, .range, .field'),
        state = !pressable
          ? ''
          : node.matches(':active')
            ? 'down'
            : node.matches(':hover, :focus-within')
              ? 'on'
              : '';
      if (state !== skin.was) {
        skin.speed += state === 'down' ? -26 : state ? 15 : 9;
        skin.was = state;
      }
      const lit = skin.lit + ((state ? 1 : 0) - skin.lit) * (1 - Math.exp(-12 * dt));
      [skin.sway, skin.speed] = spring(skin.sway, skin.speed, 0, dt, 420, 7);
      const goal = this.goalOf(skin);
      let moving = Math.abs(lit - skin.lit) > 0.002 || Math.abs(skin.speed) > 0.03;
      skin.lit = lit;
      if (goal) {
        if (Number.isNaN(skin.value)) [skin.value, skin.width] = goal;
        const direct = node.classList.contains('range');
        [skin.value, skin.valueSpeed] = direct
          ? [goal[0], 0]
          : spring(skin.value, skin.valueSpeed, goal[0], dt, 380, 26);
        moving ||= Math.abs(goal[0] - skin.value) + Math.abs(skin.valueSpeed) > 0.001;
        moving ||= Math.abs(goal[1] - skin.width) > 0.3;
        skin.width += (goal[1] - skin.width) * (1 - Math.exp(-18 * dt));
      }
      // At rest the colours only drift: a few times a second is enough, in turns.
      const idle = !this.calm && (this.turn + i) % 5 === 0;
      const slid = node.classList.contains('range') && goal![0] !== skin.shown;
      if (moving || idle || slid || !skin.drawn) due.push(skin);
      if (goal) skin.shown = goal[0];
    }
    if (due.length) this.paintAll(due, now);
  }
  /** Paints all that is due on one sheet and hands it out: the sheet is only copied once that way. */
  private paintAll(due: Skin[], now: number) {
    const { gl, sheet } = this,
      dpr = Math.min(devicePixelRatio, 2),
      spots: { skin: Skin; x: number; y: number; width: number; height: number }[] = [];
    let x = 0,
      y = 0,
      row = 0,
      wide = 0;
    const limit = Math.max(2048, ...due.map(({ w }) => Math.round((w + 2 * EDGE) * dpr)));
    for (const skin of due.sort((a, b) => b.h - a.h)) {
      const width = Math.round((skin.w + 2 * EDGE) * dpr),
        height = Math.round((skin.h + 2 * EDGE) * dpr);
      if (x + width > limit) {
        x = 0;
        y += row;
        row = 0;
      }
      spots.push({ skin, x, y, width, height });
      x += width;
      row = Math.max(row, height);
      wide = Math.max(wide, x);
    }
    const tall = y + row;
    if (sheet.width < wide || sheet.height < tall) {
      sheet.width = Math.max(sheet.width, wide);
      sheet.height = Math.max(sheet.height, tall);
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const spot of spots) {
      gl.viewport(spot.x, sheet.height - spot.y - spot.height, spot.width, spot.height);
      this.paint(spot.skin, now, spot.width, spot.height, dpr);
    }
    for (const { skin, x, y, width, height } of spots) {
      const { canvas } = skin,
        c = canvas.getContext('2d')!;
      if (canvas.width !== width || canvas.height !== height)
        Object.assign(canvas, { width, height });
      c.globalCompositeOperation = 'copy';
      c.drawImage(sheet, x, y, width, height, 0, 0, width, height);
      skin.drawn = true;
    }
  }
  /** Where the liquid or the bubble in a tube has to be (a share of the tube), and how wide that is. */
  private goalOf({ node, w }: Skin): [number, number] | null {
    const { classList: is } = node;
    if (is.contains('toggle')) return [node.getAttribute('aria-checked') === 'true' ? 1 : 0, 0];
    if (is.contains('range')) return [Number(node.querySelector('input')!.value) / 100, 0];
    if (is.contains('seg')) {
      const on = node.querySelector<HTMLElement>('[aria-pressed="true"]');
      return on && [(on.offsetLeft + on.offsetWidth / 2) / w, on.offsetWidth / 2];
    }
    if (is.contains('health')) return [share(node.querySelector('i')!), 0];
    if (node.matches('u, .tiers i')) return [share(node), 0];
    return null;
  }
  private paint(skin: Skin, now: number, width: number, height: number, dpr: number) {
    const { gl, at } = this,
      { node, w, h } = skin,
      look = this.lookOf(skin),
      time = this.calm ? 0 : now / 1000,
      is = node.classList,
      slider = is.contains('range'),
      half = { x: w / 2, y: slider ? 8 : h / 2 },
      round = Math.min(half.x, half.y),
      breath = this.calm ? 0 : Math.sin(time * 0.9 + skin.seed) * Math.min(look.bow, 6) * 0.16,
      sway = skin.sway * look.jelly,
      two = (name: string, a: number, b: number) => gl.uniform2f(at[name]!, a * dpr, b * dpr),
      one = (name: string, a: number) => gl.uniform1f(at[name]!, a);
    two('size', width / dpr, height / dpr);
    two('halfs', half.x, half.y);
    // A round part stays round; only its wobble shows.
    // A small panel bows less than a big one, so that neighbours do not run into each other.
    const bow =
      is.contains('jar') || is.contains('bub') || is.contains('map')
        ? 0
        : Math.min(look.bow, Math.max(1.5, round * 0.05));
    two('bow', bow + breath + sway, bow - breath - sway);
    one('corner', Math.min(look.corner ?? round, round) * dpr);
    // Small parts have a finer rim.
    one('unit', dpr * (round < 9 ? 0.6 : round < 20 ? 0.8 : 1));
    one('time', time);
    one('seed', skin.seed);
    one('lit', skin.lit);
    one('warm', look.warm);
    gl.uniform4f(at.inner!, ...look.inner);
    gl.uniform4f(at.outer!, ...look.outer);
    gl.uniform3f(at.glow!, ...look.glow);
    gl.uniform3f(at.pale!, ...look.edge);

    const { value } = skin,
      upright = node.matches('.tiers i'),
      long = (upright ? half.y : half.x) - 2.5;
    let from = -long,
      to = -long + 2 * long * value,
      cover = 0.96,
      liquid: Colour = LIQUID.sun;
    gl.uniform2f(at.knobKind!, 0, 0);
    if (is.contains('toggle')) {
      const r = half.y - 3,
        x = (value * 2 - 1) * (half.x - half.y),
        stretch = Math.min(Math.abs(skin.valueSpeed) * 0.9, 9);
      to = x + r;
      cover *= Math.min(1, Math.max(0, value * 1.6));
      gl.uniform4f(at.knob!, x * dpr, 0, (r + stretch) * dpr, (r - stretch * 0.25) * dpr);
      gl.uniform2f(at.knobKind!, 1, 0);
    } else if (slider) {
      const x = (value * 2 - 1) * (half.x - 16);
      to = x;
      gl.uniform4f(at.knob!, x * dpr, 0, (15 + sway) * dpr, (15 - sway) * dpr);
      gl.uniform2f(at.knobKind!, 1, 0);
    } else if (is.contains('seg')) {
      cover = 0;
      const stretch = Math.min(Math.abs(skin.valueSpeed) * 5, 12);
      gl.uniform4f(
        at.knob!,
        (value * w - half.x) * dpr,
        0,
        (skin.width + stretch) * dpr,
        (half.y - 4 - stretch * 0.2) * dpr,
      );
      gl.uniform2f(at.knobKind!, 1, 1);
    } else if (Number.isNaN(value)) cover = 0;
    else if (upright) liquid = LIQUID.foe;
    else if (is.contains('xp')) liquid = LIQUID.green;
    else if (!is.contains('near-full') && !node.closest('.guns')) liquid = LIQUID.blue;
    if (upright) from = -long;
    gl.uniform3f(at.fill!, from * dpr, to * dpr, upright ? 1 : 0);
    gl.uniform4f(at.liquid!, ...liquid, cover);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
