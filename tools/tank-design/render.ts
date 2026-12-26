import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';
import {
  contactSheetSvg,
  sheetLayout,
  sheetRingsSvg,
  tankLabels,
  type SheetItem,
  type SheetOptions,
} from './lib/contact-sheet';
import { DEFAULT_BACKGROUND, parseRenderOptions, type RenderOptions } from './lib/render-options';
import {
  labelHeight,
  PLACEMENT_SQUARE,
  tankBubbleFrames,
  tankFrameSvgs,
  tankStripSvg,
  tankSvg,
  textColorOn,
  type TankSvgOptions,
} from './lib/render-svg';
import { parseItems, parseRowBreaks } from './lib/sheet-spec';
import { styleFigureLines, styleFlags, styleLabel, styleMetrics } from './lib/style';
import { houseEntries, houseReference, referenceEntries, firstBoss } from './lib/style-house';
import { tankFacts } from './lib/tank-facts';
import {
  BUILT_IN_GROUPS,
  builtInTanks,
  designCode,
  loadTank,
  tankTier,
  type LoadedTank,
  type TankGroup,
} from './lib/tank-load';
import type { Painter } from './photoreal/painter';

/*
 * bun run tank:render <id|code|file.json> [--out x.png] [--size 512] [--ring]
 * bun run tank:render --sheet players|enemies|bosses|all --out x.png
 * bun run tank:render --ids a,b,c --out x.png      (a custom sheet)
 * bun run tank:render --files a.json,b.json --out x.png
 * Also: --flat, --side, --background, --no-label, --facts (print the facts as JSON),
 * --facts-out file.json, --columns n, --cell px, --title text, --same-scale (the default for
 * sheets), --items, --row-breaks.
 * Pictures are photoreal (the game's own picture maker, in headless Chromium) unless --flat.
 */

const USAGE = `Usage:
  bun run tank:render <id|code|file.json> [--out x.png] [--size 512] [--ring] [--facts]
  bun run tank:render <id|code|file.json> --frames 8 --step 5 --out x.webp   (or --strip --out x.png)
  bun run tank:render --sheet players|enemies|bosses|all --out x.png
  bun run tank:render --ids a,b,c [--files a.json,b.json] --out x.png
  bun run tank:render --items id:Manta,file:a.json,id:Maelstrom [--row-breaks 1,2] --out x.png
    --items keeps the given order and mixes ids and files (a bare entry is an id; --ids and
    --files list all ids, then all files). --row-breaks lists the tank indexes (from 0) that
    start a new row on a custom sheet, e.g. 3,7 gives rows of tanks 0-2, 3-6 and 7 on.
    An entry may end in @label (text after the last @): "file:/p.json@A (round 2)" shows
    "A (round 2) · <name>" as the first label line. No file needs editing.
  Picture: photoreal, as on the game's tank cards (needs Chromium: bunx playwright install chromium).
    --flat draws the flat bubble drawing instead: fast, no browser. An .svg is always flat.
    --side player|enemy (default player, as on every tank card; photoreal only)
    --background none|game|#rgb|#rrggbb (default #101a2b; game = the sand, photoreal only)
    --no-label leaves the text off a single tank (also left off with none and below size 200).
    --size 16-4096, --cell 64-2048.
  Sheets: --rings draws each tank's tier ring (faint dashed circle) at the shared scale;
    with --square, tier 5+ tanks also get the +-283.5 placement square (faint dotted, clipped
    to the cell). Labels show "T8 · 50 parts · 6 animated" (parts 1501-1505, limbs included).
  JSON parts: "key" names a part; "twin" is a key or an index in "parts"; twins must be
    reciprocal groups of 2 to 4 (reported in facts.valid). "mirror": true adds a copy mirrored
    across y=0 (y -> -y, rotation -> -rotation) twinned with it; a part on y=0 gets no copy.
  "limbs": runs of parts along a path, expanded after "parts" (keys <key>-<i>):
    { "path": [[x,y],...], "kind": "tentacle"|"smooth-tentacle"|"bubbles"|"wiggle",
      "scale": n|[start,end], "type": 1002, "radius": [r0,r1], "gap": 0, "mirror": true, "key": "tailL" }
    tentacle = part 1503 (41.8 px long at scale 1), smooth-tentacle = 1504 (45.55 px), wiggle = 1501
    (13.1 px). Their art points to -x with the base at the part origin, so each part sits with its
    base where the last one ended and turns by (path direction + 180 degrees). bubbles = a chain of
    "type" bubbles whose radius runs r0 -> r1, touching (or "gap" px apart). Scale is 0.1 to 3.
    "mirror": true adds y-mirrored twins of every part. See lib/limbs.ts.
  Animation: --frames N [--step K] renders N frames K game frames apart (default 5), as an
    animated WebP (--out x.webp), or all frames side by side in one image with --strip (--out x.png).
  Facts: bodyCells (the cells the game turns into the tier) and tierRange (that tier's cell range);
    overlap (1 - union / sum of body circle areas), maxCentre (largest |x| or |y| of any part centre;
    tiers 5 and up allow 283.5), bodyExtent (as extent, body parts only), weaponScaleRange.
  Code: --code prints the tank code (as the editor loads it); --code-out file.txt writes it.
  A tank JSON with both "code" and "parts" uses "parts"; a differing code is ignored with a
  warning on stderr.
  Style: --facts also holds "style" (house-style metrics of the body bubbles) and "styleFlags" (the
    metrics outside the built-in range: min to max over players and enemies tier 1-6, widened by 5%
    of the span, so no such built-in is flagged; the first boss is reported by --style-ref but
    does not define the range, it is an outlier). Sheets add a "style: ok" or "style: 2 off (depth, buried)" line.
    --style-labels prints the key style figures with the house range under each tank of a sheet
    (orange = outside the range, red = far outside).
    --style-ref --out-json file.json computes the metrics of every built-in tank and the range.
  Options: --facts-out file.json --columns n --cell px --title text`;

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(1);
}

let options: RenderOptions;
try {
  options = parseRenderOptions(process.argv.slice(2));
} catch (error) {
  fail((error as Error).message);
}
const { flag, positional } = options;

function loadArg(arg: string): LoadedTank {
  let tank: LoadedTank;
  try {
    tank = arg.endsWith('.json')
      ? loadTank(JSON.parse(readFileSync(arg, 'utf8')) as object)
      : loadTank(arg);
  } catch (error) {
    const message = (error as Error).message;
    throw new Error(arg.endsWith('.json') ? `${arg}: ${message}` : message);
  }
  if (tank.warning) console.error(`warning: ${arg}: ${tank.warning}`);
  return tank;
}

async function writeImage(svg: string, out: string) {
  mkdirSync(dirname(out), { recursive: true });
  if (out.endsWith('.svg')) writeFileSync(out, svg);
  else await sharp(Buffer.from(svg)).png().toFile(out);
  console.error(`wrote ${out}`);
}

/** Every frame as a PNG, joined as the pages of an animated WebP (frame time 1/12 s). */
async function writeAnimation(pages: Buffer[], out: string) {
  mkdirSync(dirname(out), { recursive: true });
  await sharp(pages, { join: { animated: true } })
    .webp({ loop: 0, delay: new Array(pages.length).fill(83) })
    .toFile(out);
  console.error(`wrote ${out}`);
}

/** One browser for the whole command; Playwright is only loaded when a picture needs it. */
async function photoreal(tanks: number, draw: (painter: Painter) => Promise<void>) {
  const { openPainter } = await import('./photoreal/painter');
  const started = performance.now();
  const painter = await openPainter();
  const ready = performance.now();
  try {
    await draw(painter);
  } finally {
    await painter.close();
  }
  const seconds = (ms: number) => (ms / 1000).toFixed(1);
  console.error(
    `drew ${tanks} tanks in ${seconds(performance.now() - started)} s (browser start ${seconds(ready - started)} s)`,
  );
}

function writeJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  console.error(`wrote ${path}`);
}

let referenceCache: ReturnType<typeof houseReference> | undefined;
const getReference = () => (referenceCache ??= houseReference());

/** The facts of a design plus its style metrics and the flags against the house range. */
function factsWithStyle(design: LoadedTank['design']) {
  const style = styleMetrics(design);
  const flags = styleFlags(style, getReference());
  return {
    facts: { ...tankFacts(design), style, styleFlags: flags.map((f) => f.text) },
    flags,
    style,
  };
}

async function styleRef() {
  const out = flag('out-json');
  if (!out) fail('--style-ref needs --out-json file.json.');
  const entries = houseEntries();
  const reference = houseReference(entries);
  const row = (e: (typeof entries)[number]) => ({
    id: e.id,
    name: e.name,
    tier: e.tier,
    metrics: e.metrics,
  });
  const boss = firstBoss();
  writeJson(out, {
    range: reference,
    rangeFrom: referenceEntries(entries).map((e) => `${e.group}:${e.name}`),
    players: entries.filter((e) => e.group === 'players' && e.tier <= 6).map(row),
    enemies: entries.filter((e) => e.group === 'enemies' && e.tier <= 6).map(row),
    firstBoss: entries.filter((e) => e.group === 'bosses' && e.id === boss.id).map(row),
    tier7and8: entries.filter((e) => e.tier >= 7).map(row),
  });
}

interface Entry {
  group?: TankGroup;
  name: string;
  design: LoadedTank['design'];
  /** From an `@label` suffix of an --items entry. */
  label?: string;
}

function sheetEntries(): Entry[] {
  const sheet = flag('sheet');
  const entries: Entry[] = [];
  if (sheet) {
    const groups: TankGroup[] =
      sheet === 'all' ? ['players', 'enemies', 'bosses'] : [sheet as TankGroup];
    for (const g of groups) {
      if (!BUILT_IN_GROUPS[g]) fail(`Unknown sheet group "${sheet}".`);
      entries.push(
        ...BUILT_IN_GROUPS[g].map((design) => ({ group: g, name: design.name, design })),
      );
    }
  }
  if (flag('items') && (flag('ids') || flag('files') || sheet))
    fail('--items cannot be combined with --ids, --files or --sheet.');
  const sources = flag('items')
    ? parseItems(flag('items')!)
    : [
        ...(flag('ids') ?? '')
          .split(',')
          .filter(Boolean)
          .map((value) => ({ kind: 'id' as const, value })),
        ...(flag('files') ?? '')
          .split(',')
          .filter(Boolean)
          .map((value) => ({ kind: 'file' as const, value })),
      ];
  for (const s of sources) {
    const t = s.kind === 'file' ? loadArg(s.value) : loadTank(s.value);
    entries.push({ name: t.name, design: t.design, label: (s as { label?: string }).label });
  }
  return entries;
}

/** A sheet with the photoreal tanks laid on the SVG of everything else, all at one scale. */
async function photorealSheet(
  out: string,
  entries: Entry[],
  items: SheetItem[],
  sheetOptions: SheetOptions,
) {
  const { cell } = sheetOptions;
  const game = options.background === 'game';
  const designs = entries.map((e) => ({ ...e.design, name: e.name }));
  await photoreal(items.length, async (painter) => {
    const reaches: number[] = [];
    for (const design of designs) reaches.push(await painter.measure(design));
    const pxPerUnit =
      (cell / 2 - 6) / Math.max(10, ...reaches, ...items.map((item) => item.ring ?? 0));
    const scaled: SheetOptions = {
      ...sheetOptions,
      pxPerUnit,
      background: game ? DEFAULT_BACKGROUND : options.background,
    };
    const layers: OverlayOptions[] = [];
    for (const { index, drawX, drawY } of sheetLayout(items, scaled).cells) {
      const input = await painter.paint({
        design: designs[index]!,
        width: cell,
        height: cell,
        pxPerUnit,
        side: options.side,
        game,
        time: 0,
      });
      layers.push({ input, left: drawX, top: drawY });
    }
    // The sand covers the rings under it, so they go on again.
    if (game && items.some((item) => item.ring || item.square))
      layers.push({ input: Buffer.from(sheetRingsSvg(items, scaled)), left: 0, top: 0 });
    const base = contactSheetSvg(items, { ...scaled, shapes: false });
    const png = await sharp(Buffer.from(base)).composite(layers).png().toBuffer();
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, png);
    console.error(`wrote ${out}`);
  });
}

async function sheet() {
  let entries = sheetEntries();
  if (!entries.length) fail('Nothing to draw.');
  const grouped = flag('sheet') !== undefined;
  // Built-in groups are sorted by tier, one row per tier; custom lists keep their order.
  if (grouped)
    entries = entries
      .map((e, i) => ({ e, i, tier: tankTier(e.design), g: e.group }))
      .sort((a, b) => a.tier - b.tier || a.i - b.i)
      .map((x) => x.e);
  const groupOrder = ['players', 'enemies', 'bosses'];
  if (flag('sheet') === 'all')
    entries.sort((a, b) => groupOrder.indexOf(a.group!) - groupOrder.indexOf(b.group!));
  const styled = entries.map((e) => factsWithStyle(e.design));
  const facts = styled.map((s) => s.facts);
  const rowBreaks: number[] = [];
  if (flag('row-breaks') && !grouped)
    rowBreaks.push(...parseRowBreaks(flag('row-breaks')!, entries.length));
  if (grouped)
    entries.forEach((e, i) => {
      if (i > 0 && (facts[i].tier !== facts[i - 1].tier || e.group !== entries[i - 1].group))
        rowBreaks.push(i);
    });
  const items: SheetItem[] = entries.map((e, i) => {
    const line = styleLabel(styled[i].flags);
    const drawing = {
      design: e.design,
      ring: flag('rings') ? facts[i].ring : undefined,
      square: flag('rings') && flag('square') && facts[i].tier >= 5 ? PLACEMENT_SQUARE : undefined,
    };
    if (!flag('style-labels'))
      return { ...drawing, labels: tankLabels(e.name, facts[i], line, e.label) };
    const figures = styleFigureLines(styled[i].style, getReference());
    const animated = facts[i].animatedParts ? ` · ${facts[i].animatedParts} animated` : '';
    return {
      ...drawing,
      labels: [
        e.label ? `${e.label} · ${e.name}` : e.name,
        `T${facts[i].tier} · ${facts[i].parts} parts${animated} · ${styled[i].style.bubbles} bubbles`,
        ...figures.map((f) => f.text),
        line,
      ],
      labelColors: [undefined, undefined, ...figures.map((f) => f.color), undefined],
    };
  });
  const out = flag('out');
  if (out) {
    const sheetOptions: SheetOptions = {
      columns: options.columns ?? (grouped ? 8 : Math.min(3, items.length)),
      cell: options.cell ?? (grouped ? 230 : 420),
      rowBreaks,
      title: flag('title') ?? (flag('sheet') ? `Soap Tank ${flag('sheet')}` : undefined),
      background: options.background,
    };
    if (options.flat) await writeImage(contactSheetSvg(items, sheetOptions), out);
    else await photorealSheet(out, entries, items, sheetOptions);
  }
  const wanted = flag('facts-out');
  const rows = entries.map((e, i) => ({
    id: e.design.id,
    name: e.name,
    group: e.group,
    facts: facts[i],
  }));
  if (wanted) writeJson(wanted, rows);
  if (flag('facts')) console.log(JSON.stringify(rows, null, 2));
  if (!out && !wanted && !flag('facts')) fail('Give --out, --facts or --facts-out.');
}

/** One tank, or its frames, as on the game's cards. */
async function photorealSingle(
  out: string,
  tank: LoadedTank,
  label: string[],
  ring: number | undefined,
) {
  const { size, frames, background } = options;
  const design = { ...tank.design, name: tank.name };
  const game = background === 'game';
  const behind = game ? DEFAULT_BACKGROUND : background;
  const height = size - labelHeight(label.length);
  const poses = frames ? tankBubbleFrames(design, frames, options.step) : [undefined];
  await photoreal(1, async (painter) => {
    // A ring or an animation needs the origin in the middle, at one scale; else it is a card.
    let pxPerUnit: number | undefined;
    if (ring || frames) {
      let reach = 0;
      for (const pose of poses)
        reach = Math.max(reach, await painter.measure(design, pose?.bubbles));
      pxPerUnit = (Math.min(size, height) / 2 - 6) / Math.max(10, reach, ring ?? 0);
    }
    const svg: TankSvgOptions = {
      size,
      pxPerUnit: pxPerUnit ?? 1,
      ring,
      label,
      textColor: textColorOn(behind),
    };
    const none = { parts: [] };
    const base = Buffer.from(
      tankSvg(none, { ...svg, background: behind === 'none' ? undefined : behind }),
    );
    // The sand covers the ring under it, so it goes on again (without the text).
    const above =
      game && ring
        ? [{ input: Buffer.from(tankSvg(none, { ...svg, label: label.map(() => '') })) }]
        : [];
    const pages: Buffer[] = [];
    for (const pose of poses) {
      const input = await painter.paint({
        design,
        bubbles: pose?.bubbles,
        width: size,
        height,
        pxPerUnit,
        side: options.side,
        game,
        time: pose ? pose.frame / 60 : 0,
      });
      pages.push(
        await sharp(base)
          .composite([{ input, left: 0, top: 0 }, ...above])
          .png()
          .toBuffer(),
      );
    }
    if (frames && !flag('strip')) return writeAnimation(pages, out);
    const image =
      pages.length === 1
        ? pages[0]!
        : await sharp({
            create: {
              width: size * pages.length,
              height: size,
              channels: 4,
              background: { r: 0, g: 0, b: 0, alpha: 0 },
            },
          })
            .composite(pages.map((input, i) => ({ input, left: i * size, top: 0 })))
            .png()
            .toBuffer();
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, image);
    console.error(`wrote ${out}`);
  });
}

async function flatSingle(
  out: string,
  tank: LoadedTank,
  label: string[],
  ring: number | undefined,
) {
  const { size, frames, step, background } = options;
  const drawing: TankSvgOptions = {
    size,
    ring,
    background: background === 'none' ? undefined : background,
    label,
    textColor: textColorOn(background),
  };
  if (!frames) return writeImage(tankSvg(tank.design, drawing), out);
  if (flag('strip')) return writeImage(tankStripSvg(tank.design, frames, step, drawing), out);
  const pages = await Promise.all(
    tankFrameSvgs(tank.design, frames, step, drawing).map((svg) =>
      sharp(Buffer.from(svg)).png().toBuffer(),
    ),
  );
  await writeAnimation(pages, out);
}

async function single() {
  const out = flag('out');
  if (out && options.frames && !flag('strip') && !out.endsWith('.webp'))
    fail('--frames needs --out x.webp (animated) or --strip with a .png/.svg --out.');
  const tank = loadArg(positional[0]!);
  const { facts } = factsWithStyle(tank.design);
  const ring = flag('ring') ? facts.ring : undefined;
  // Three lines of text need room, and there is nothing to read them against on "none".
  const labelled = !flag('no-label') && options.background !== 'none' && options.size >= 200;
  const label = labelled ? tankLabels(tank.name, facts).slice(0, 3) : [];
  if (out) await (options.flat ? flatSingle : photorealSingle)(out, tank, label, ring);
  if (flag('facts-out')) writeJson(flag('facts-out')!, facts);
  if (flag('facts')) console.log(JSON.stringify(facts, null, 2));
  const codeOut = flag('code-out');
  if (flag('code') || codeOut) {
    const code = designCode(tank.design);
    if (codeOut) {
      mkdirSync(dirname(codeOut), { recursive: true });
      writeFileSync(codeOut, `${code}\n`);
      console.error(`wrote ${codeOut}`);
    }
    if (flag('code')) console.log(code);
  }
  if (!out && !flag('facts') && !flag('facts-out') && !flag('code') && !codeOut)
    fail('Give --out, --facts, --facts-out, --code or --code-out.');
}

async function main() {
  for (const note of options.notes) console.error(note);
  if (flag('style-ref')) await styleRef();
  else if (flag('sheet') || flag('ids') || flag('files') || flag('items')) await sheet();
  else if (positional.length) await single();
  else if (flag('facts-out')) {
    writeJson(
      flag('facts-out')!,
      builtInTanks().map(({ group, design }) => ({
        id: design.id,
        name: design.name,
        group,
        facts: factsWithStyle(design).facts,
      })),
    );
  } else fail('Give a tank or --sheet.');
}

// A bad input is one line, not a stack trace; the usage text is for wrong flags.
try {
  await main();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
