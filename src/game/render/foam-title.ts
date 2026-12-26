import type { homeLayout } from './menu-foam';

/**
 * The game's name on home, written in fresh suds (decision 293): bubbles packed into the letters. The
 * places were packed once, largest first, into the letters of M PLUS Rounded 1c (Open Font License),
 * so no font is loaded. In a box of 900 by 230 whose middle line is at 115.
 */
const WIDTH = 900,
  HEIGHT = 230,
  MIDDLE = 115;
const PLACES: readonly [radius: number, places: string][] = [
  [
    16,
    '843,128 815,105 188,129 181,155 852,160 740,97 760,151 284,138 516,146 82,145 651,125 42,130 403,126 142,96 651,157 601,170 35,102 142,169 344,181 597,140 814,157 519,117 518,90 340,209 245,171 278,97 700,132 630,95 819,128 72,171 755,113 338,154 808,61 856,105 339,118 703,107 34,170 123,115 381,97 230,152 524,168 386,172 126,144 285,161 703,167 338,96 400,152',
  ],
  [
    14,
    '167,97 498,97 604,95 79,94 253,95 541,99 512,68 291,117 630,166 362,168 548,174 232,99 164,171 245,132 62,136 620,129 57,93',
  ],
  [12, '811,84 188,103 264,167 870,168 830,144 765,131 652,103 753,170'],
  [
    10,
    '407,107 363,99 583,157 295,176 806,175 804,139 874,93 339,136 721,96 54,168 698,90 651,176 263,125 25,119 695,151 803,119',
  ],
  [
    8,
    '822,76 198,145 175,113 636,138 113,130 618,177 333,194 558,98 125,164 767,100 755,89 637,114 800,92 852,142 751,134 768,171 228,172 818,48 276,121 352,106 87,162 528,70 414,141 660,141 404,170 226,135',
  ],
  [
    6,
    '299,144 713,140 509,129 139,112 586,169 707,150 265,87 127,99 822,176 508,160 746,125 197,114 616,163 396,109 406,95 881,178 197,157 688,115 829,116 825,86 603,125 852,175 136,124 26,130 257,180 635,153 809,44 618,85 396,90 690,98 714,122 587,101 840,109 398,99 688,162 800,106 46,114 388,112 176,139 649,90 351,142 74,128 518,55 662,113 42,88 353,193 329,183 67,152 526,60 369,88 154,87 799,48 279,176 295,102 68,103 327,165 178,88 645,142 140,151 504,83 300,129 594,155 354,153 202,121 582,142 47,181',
  ],
  [
    5,
    '726,87 176,176 68,84 798,78 711,89 631,121 700,181 353,217 220,163 272,149 532,109 533,182 129,175 532,149 326,124 769,116 86,174 112,147 415,154 371,181 715,150 138,134 843,146 326,111 351,134 858,90 326,212 51,106 391,135 745,149 797,156 59,182 522,133 269,136 616,100 503,134 385,154 202,134 538,164 556,107 270,156 154,183 116,156 822,58 864,181 530,131 725,108 485,96 243,86 94,156 64,123 302,168 762,179 328,173 373,161 20,109 507,107 132,157 92,100 687,173 333,222 533,88 591,127 82,129 192,169 48,143',
  ],
];

export interface TitleBubble {
  x: number;
  y: number;
  r: number;
  /** When it is blown, 0 to about 1.2: from left to right, not too tidy. */
  order: number;
  /** Seconds until it is whole again. */
  gone: number;
}
export const titleBubbles = (): TitleBubble[] =>
  PLACES.flatMap(([r, places]) =>
    places.split(' ').map((place, i) => {
      const [x, y] = place.split(',').map(Number) as [number, number];
      return { x, y, r, order: x / WIDTH + ((i * 0.618) % 1) * 0.25, gone: 0 };
    }),
  );

/** Room round the letters for their shade, in the box's own pixels. */
const EDGE = 20;
/** Seconds the whole name takes to be blown, and how near (box pixels) others burst along. */
const BLOW_SECONDS = 1.4,
  ALONG = 26;

const clamp = (n: number) => Math.min(1, Math.max(0, n));

export class FoamTitle {
  readonly bubbles = titleBubbles();
  private blown = 0;
  /** Something burst since the last step. */
  private burst = false;
  private suds: HTMLCanvasElement | null = null;
  private painted = '';

  /** `whole`: there at once, not blown bubble by bubble. */
  constructor(whole: boolean) {
    if (whole) this.blown = 1;
  }
  /** The size of one of its bubbles now, 0 to 1. */
  private size({ order, gone }: TitleBubble) {
    return clamp((this.blown * 1.5 - order) * 4) * clamp(1 - gone * 4);
  }
  /** Answers whether it looks different now. */
  step(seconds: number): boolean {
    let moved = this.blown < 1 || this.burst;
    this.burst = false;
    this.blown = Math.min(1, this.blown + seconds / BLOW_SECONDS);
    for (const bubble of this.bubbles)
      if (bubble.gone > 0) {
        const before = this.size(bubble);
        bubble.gone = Math.max(0, bubble.gone - seconds);
        moved ||= before !== this.size(bubble);
      }
    return moved;
  }
  /**
   * Bursts the bubble at a place of the window and its near neighbours, and answers with what burst
   * (window pixels); empty when there is none. `random` 0 to 1.
   */
  popAt(x: number, y: number, place: ReturnType<typeof homeLayout>, random = Math.random) {
    const k = place.title.width / WIDTH,
      at = { x: (x - place.x) / k + WIDTH / 2, y: (y - place.title.y) / k + MIDDLE },
      hit = this.bubbles.find(
        (one) => this.size(one) > 0.5 && Math.hypot(one.x - at.x, one.y - at.y) < one.r + 3,
      );
    if (!hit) return [];
    this.burst = true;
    return this.bubbles
      .filter((one) => this.size(one) > 0.5 && Math.hypot(one.x - hit.x, one.y - hit.y) < ALONG)
      .map((one) => {
        one.gone = 2.2 + random();
        return {
          x: place.x + (one.x - WIDTH / 2) * k,
          y: place.title.y + (one.y - MIDDLE) * k,
          r: one.r * k,
        };
      });
  }
  /** Whether there is a bubble at this place of the window. */
  has(x: number, y: number, place: ReturnType<typeof homeLayout>) {
    const k = place.title.width / WIDTH,
      at = { x: (x - place.x) / k + WIDTH / 2, y: (y - place.title.y) / k + MIDDLE };
    return this.bubbles.some(
      (one) => this.size(one) > 0.5 && Math.hypot(one.x - at.x, one.y - at.y) < one.r + 3,
    );
  }
  /** Paints it, `width` CSS pixels wide without its edge; the canvas takes the size that needs. */
  paint(canvas: HTMLCanvasElement, width: number, pixelRatio: number, changed: boolean) {
    const key = `${width} ${pixelRatio}`;
    if (!changed && key === this.painted) return;
    this.painted = key;
    const k = width / WIDTH,
      full = { width: (WIDTH + 2 * EDGE) * k, height: (HEIGHT + 2 * EDGE) * k };
    canvas.width = Math.round(full.width * pixelRatio);
    canvas.height = Math.round(full.height * pixelRatio);
    canvas.style.width = `${full.width}px`;
    canvas.style.height = `${full.height}px`;
    // The middle line of the letters lies on the canvas's middle.
    const c = canvas.getContext('2d');
    if (!c) return;
    c.scale(k * pixelRatio, k * pixelRatio);
    c.translate(EDGE, EDGE);
    // One soft dark shape under all of it, so that it reads on light sand.
    c.fillStyle = 'rgb(4 40 56 / 0.34)';
    for (const spread of [3, 6]) {
      c.beginPath();
      for (const one of this.bubbles) {
        const r = one.r * this.size(one);
        if (r <= 0.3) continue;
        c.moveTo(one.x + r + spread, one.y + 4);
        c.arc(one.x, one.y + 4, r + spread, 0, 7);
      }
      c.fill();
    }
    const suds = (this.suds ??= bakeSuds());
    for (const one of this.bubbles) {
      const r = one.r * this.size(one) * 1.06;
      if (r > 0.3) c.drawImage(suds, one.x - r, one.y - r, r * 2, r * 2);
    }
  }
}

/** One white bubble, with only a breath of blue and pink at its edge. */
function bakeSuds() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const c = canvas.getContext('2d')!,
    body = c.createRadialGradient(40, 36, 4, 48, 48, 46);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.62, '#f1fbff');
  body.addColorStop(0.86, '#c4e9fb');
  body.addColorStop(1, '#7fbfe0');
  c.fillStyle = body;
  c.beginPath();
  c.arc(48, 48, 46, 0, 7);
  c.fill();
  c.strokeStyle = 'rgb(255 214 232 / 0.75)';
  c.lineWidth = 5;
  c.beginPath();
  c.arc(48, 48, 38, 0.35, 1.5);
  c.stroke();
  c.fillStyle = '#fff';
  c.beginPath();
  c.ellipse(33, 27, 11, 5, -0.7, 0, 7);
  c.fill();
  return canvas;
}
