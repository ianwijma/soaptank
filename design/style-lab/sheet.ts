/*
 * Composes 2x2 overview sheets from existing boards in design/style-lab/out/
 * to design/style-lab/out/sheets/. Run render.ts first if boards are missing.
 *   bun design/style-lab/sheet.ts
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const root = new URL('./', import.meta.url).pathname;
const out = `${root}out/`;
const sheets = `${out}sheets/`;
mkdirSync(sheets, { recursive: true });

const BEFORE = 'Before (current look) — for reference';
// crop: board px. dir: sub folder of out/ (out/round4/ keeps the round 4 boards for comparison)
type Cell = { label: string; file: string; crop?: { x: number; y: number; w: number; h: number }; dir?: string };
const CLOSEUP = { x: 650, y: 1164, w: 590, h: 396 }; // the Hellbug close-up panel on a board
const GAMEPLAY = { x: 832, y: 40, w: 1528, h: 700 }; // the gameplay panel on a 2400x1600 board
const cell = (n: string, label: string): Cell => ({ label: `${n} ${label}`, file: n });
const before: Cell = { label: BEFORE, file: '00' };

const names: Record<string, string> = {
  '01': '01-iridescent-film', '02': '02-glass-lather', '03': '03-neon-foam', '04': '04-bathhouse-tile',
  '05': '05-bold-ink', '06': '06-abyss-glow', '07': '07-laundromat-pop', '08': '08-petri-lab',
  '09': '09-liquid-chrome', '10': '10-soft-clay',
  '11': '11-film-deep', '12': '12-film-vivid', '13': '13-film-daylight', '14': '14-film-solid',
  '15': '15-deep-glow-a', '16': '16-deep-glow-b', '17': '17-deep-glow-c',
  '18': '18-world-start', '19': '19-world-75', '20': '20-world-50', '21': '21-world-25', '22': '22-world-far',
};
const fileOf = (id: string) => (id === '00' ? '00-current.png' : `${names[id]}.png`);

const jobs: { out: string; title: string; cells: Cell[] }[] = [
  { out: 'q1-styles-01-04', title: 'Question 1 of 3 — which of styles 01–04 do you like?',
    cells: [cell('01', 'Iridescent Film'), cell('02', 'Glass Lather'), cell('03', 'Neon Foam'), cell('04', 'Bathhouse Tile')] },
  { out: 'q2-styles-05-07', title: 'Question 2 of 3 — which of styles 05–07 do you like?',
    cells: [cell('05', 'Bold Ink'), cell('06', 'Abyss Glow'), cell('07', 'Laundromat Pop'), before] },
  { out: 'q3-styles-08-10', title: 'Question 3 of 3 — which of styles 08–10 do you like?',
    cells: [cell('08', 'Petri Lab'), cell('09', 'Liquid Chrome'), cell('10', 'Soft Clay'), before] },
  { out: 'round2-film-variants', title: 'Round 2 — which Iridescent Film variant?',
    cells: [cell('11', 'Film: Deep'), cell('12', 'Film: Vivid'), cell('13', 'Film: Daylight'), cell('14', 'Film: Solid')] },
  { out: 'round2-before-after', title: 'Before and after: the new look',
    cells: [{ label: 'Before (current look)', file: '00' }, { label: 'After (01 Iridescent Film, round 1)', file: '01' }] },
  { out: 'round3-gameplay', title: 'Round 3 — gameplay panel: dark background vs light-centre background',
    cells: [
      { label: '11 Film: Deep, dark background — current pick', file: '11', crop: GAMEPLAY },
      { label: '15 Deep Glow: As is', file: '15', crop: GAMEPLAY },
      { label: '16 Deep Glow: Dark rim', file: '16', crop: GAMEPLAY },
      { label: '17 Deep Glow: Tinted body', file: '17', crop: GAMEPLAY },
    ] },
  { out: 'round4-start-vs-far', title: 'Round 4 — the same game at the start and far out',
    cells: [{ label: 'Start of the game (light)', file: '18', dir: 'round4/' }, { label: 'Far out (dark)', file: '22', dir: 'round4/' }] },
  { out: 'round5-start-vs-far', title: 'Round 5 — the same game at the start and far out',
    cells: [{ label: 'Start of the game (light)', file: '18' }, { label: 'Far out (dark)', file: '22' }] },
  { out: 'round5-before-after', title: 'Round 5 — light 100%: less colour, lighter and airier',
    cells: [
      { label: 'Before (round 4)', file: '18', dir: 'round4/', crop: GAMEPLAY },
      { label: 'After (round 5)', file: '18', crop: GAMEPLAY },
      { label: 'Before (round 4)', file: '18', dir: 'round4/', crop: CLOSEUP },
      { label: 'After (round 5)', file: '18', crop: CLOSEUP },
    ] },
];

const W = 3600, PAD = 80, GAP = 80;
const cw = (W - 2 * PAD - GAP) / 2; // cell width
const ch = Math.round((cw * 1600) / 2400); // board height at 3:2

const browser = await chromium.launch({ args: ['--no-sandbox'] });
for (const job of jobs) {
  const cells = await Promise.all(
    job.cells.map(async (c) => {
      const b64 = Buffer.from(await Bun.file(`${out}${c.dir ?? ''}${fileOf(c.file)}`).arrayBuffer()).toString('base64');
      if (c.crop) {
        // show only this part of the board, enlarged to the cell width
        const k = cw / c.crop.w;
        return `<figure><figcaption>${c.label}</figcaption><div class="crop" style="height:${Math.round(c.crop.h * k)}px"><img style="position:absolute;left:${-c.crop.x * k}px;top:${-c.crop.y * k}px;width:${2400 * k}px;height:${1600 * k}px;border:0;border-radius:0" src="data:image/png;base64,${b64}"></div></figure>`;
      }
      return `<figure><figcaption>${c.label}</figcaption><img src="data:image/png;base64,${b64}"></figure>`;
    }),
  );
  const html = `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box;margin:0}
    body{width:${W}px;background:#1b1d22;color:#f4f5f7;font-family:'DejaVu Sans',Arial,sans-serif;padding:${PAD}px}
    h1{font-size:96px;line-height:1.2;font-weight:700;padding-bottom:${GAP / 2}px;margin-bottom:${GAP}px;border-bottom:4px solid #444955}
    .grid{display:grid;grid-template-columns:${cw}px ${cw}px;gap:${GAP}px;align-items:end}
    figcaption{font-size:80px;font-weight:700;line-height:1.2;margin-bottom:32px}
    .crop{position:relative;overflow:hidden;width:${cw}px;border:4px solid #444955;border-radius:12px}
    img{display:block;width:${cw}px;height:${ch}px;border:4px solid #444955;border-radius:12px}
  </style><h1>${job.title}</h1><div class="grid">${cells.join('')}</div>`;
  const page = await browser.newPage({ viewport: { width: W, height: 2000 } });
  await page.setContent(html);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.locator('body').screenshot({ path: `${sheets}${job.out}.png` });
  console.log(`wrote ${sheets}${job.out}.png`);
  await page.close();
}
await browser.close();
