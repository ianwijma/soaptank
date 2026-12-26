import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import sharp from 'sharp';
import { compareSvg } from './lib/compare';
import { fitBubbles, type BubbleFamily, type FitOptions } from './lib/fit-bubbles';
import { maskFromRgba, type MaskMode } from './lib/mask';
import { tankFacts } from './lib/tank-facts';
import { styleOf } from './lib/style-house';
import { designFromCode } from './lib/tank-load';

/*
 * bun run tank:fit <image.png|svg> --tier 8 [--mirror y] [--reserve-bp 40] [--name X] --out-dir DIR
 * Fits plain bubbles to the picture's silhouette. Writes DIR/<name>.json (tank JSON with parts,
 * keys, twins and facts; no code), DIR/<name>.code.txt and DIR/<name>-compare.png.
 *
 * The picture's "up" becomes the tank's forward (+x); use --orient right to keep it as it is.
 */

const USAGE = `Usage:
  bun run tank:fit <image.png|svg> --tier 7|8 --out-dir DIR [options]
Options:
  --mirror y|none       mirror across the tank's long axis (picture's vertical centre line); default none
  --reserve-bp N        BP kept for weapons (default 0)
  --bp-budget N         body BP (default: the tier cap minus --reserve-bp)
  --name X              tank name and file name (default: the picture's file name)
  --orient up|right     which picture side is the tank's front (default up)
  --palette core,outline  colour families base|dark|light, e.g. dark,light (default all base)
                        colour families show only in the flat drawing; the photoreal film has one
                        colour per side
  --extent px           radius the picture is scaled to (default 0.92 of the ring)
  --sizes 1001,1005     bubble types allowed (default 1001 to 1005)
  --no-scale            keep every part at scale 1
  --reserve x,y,r;...   weapon spots kept free
  --mode auto|alpha|dark|light, --threshold 0..1, --fill-holes   how the mask is read
  --raster px           picture is read at this size (default 512)
  --penalty n, --cell px, --no-thicken, --refine n
  --max-overlap f       target overlap 0..1, e.g. 0.15: bubbles that sit on others lose gain
                        (overlap = 1 - union area / sum of circle areas; printed and on the sheet)
  --min-radius px       smallest bubble the main pass may use (the outline pass can still go smaller)
  --no-outline          skip the outline pass (the final pass of small bubbles that spends what is left)
                        it is about the shape: nothing draws a line round the tank
  --max-parts N         most body parts (default 400)
  --style house|tight   house (default): loose bubbles like the built-in tanks (no deep overlaps,
                        a little seeded jitter, gaps accepted); IoU is traded for style.
                        tight: cover the silhouette as closely as possible.
  --max-depth f         house: deepest pair allowed (1 = a centre on the other's rim; default 1.05)
  --min-depth f         house: shallowest overlap allowed; pairs clear or overlap by this much (default 0.7)
  --max-neighbours n    house: most neighbours one bubble may have (default 4)
  --seed n            house: seed of the jitter (default 1)`;

const args = process.argv.slice(2);
const flags = new Map<string, string>();
const positional: string[] = [];
const BOOLEAN = new Set(['no-scale', 'fill-holes', 'no-thicken', 'no-outline']);
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg.startsWith('--')) {
    const key = arg.slice(2);
    flags.set(key, BOOLEAN.has(key) ? 'true' : (args[++i] ?? ''));
  } else positional.push(arg);
}
const flag = (name: string) => flags.get(name);

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(1);
}

const input = positional[0];
if (!input) fail('Give a picture.');
const outDir = flag('out-dir');
if (!outDir) fail('Give --out-dir.');
const name = flag('name') ?? basename(input, extname(input));
const families = new Set(['base', 'dark', 'light']);

const options: FitOptions = {
  tier: Number(flag('tier') ?? 7),
  mirror: flag('mirror') === 'y' ? 'y' : 'none',
  reserveBp: flag('reserve-bp') ? Number(flag('reserve-bp')) : undefined,
  bpBudget: flag('bp-budget') ? Number(flag('bp-budget')) : undefined,
  orient: flag('orient') === 'right' ? 'right' : 'up',
  targetExtent: flag('extent') ? Number(flag('extent')) : undefined,
  sizes: flag('sizes')?.split(',').map(Number),
  allowScale: !flag('no-scale'),
  penalty: flag('penalty') ? Number(flag('penalty')) : undefined,
  cell: flag('cell') ? Number(flag('cell')) : undefined,
  refine: flag('refine') ? Number(flag('refine')) : undefined,
  autoThicken: !flag('no-thicken'),
  maxOverlap: flag('max-overlap') ? Number(flag('max-overlap')) : undefined,
  minRadius: flag('min-radius') ? Number(flag('min-radius')) : undefined,
  noOutline: flag('no-outline') === 'true',
  maxParts: flag('max-parts') ? Number(flag('max-parts')) : undefined,
  style: flag('style') === 'tight' ? 'tight' : 'house',
  maxDepth: flag('max-depth') ? Number(flag('max-depth')) : undefined,
  maxNeighbours: flag('max-neighbours') ? Number(flag('max-neighbours')) : undefined,
  minDepth: flag('min-depth') ? Number(flag('min-depth')) : undefined,
  seed: flag('seed') ? Number(flag('seed')) : undefined,
  reserve: flag('reserve')
    ?.split(';')
    .filter(Boolean)
    .map((s) => {
      const [x, y, r] = s.split(',').map(Number);
      return { x, y, r };
    }),
};
if (flag('palette')) {
  const [core, outline] = flag('palette')!.split(',');
  if (!families.has(core) || (outline && !families.has(outline))) fail('Unknown colour family.');
  options.palette = { core: core as BubbleFamily, outline: (outline ?? core) as BubbleFamily };
  console.error(
    'note: colour families show only in the flat drawing; the photoreal film has one colour per side',
  );
}

// Read the picture (SVG or raster) at a fixed size, with an alpha channel.
const size = Number(flag('raster') ?? 512);
const file = readFileSync(input);
const isSvg = extname(input).toLowerCase() === '.svg';
const { data, info } = await sharp(file, isSvg ? { density: 288 } : {})
  .resize(size, size, { fit: 'inside', withoutEnlargement: false })
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const { mask, mode } = maskFromRgba(data, info.width, info.height, {
  mode: (flag('mode') as MaskMode | 'auto' | undefined) ?? 'auto',
  threshold: flag('threshold') ? Number(flag('threshold')) : undefined,
  fillHoles: flag('fill-holes') === 'true',
});

const fit = fitBubbles(mask, options);

mkdirSync(outDir, { recursive: true });
const design = designFromCode(fit.code, name);
const facts = tankFacts(design);
const { style, styleFlags: styleOff } = styleOf(design);
const flagTexts = styleOff.map((f) => f.text);
const tank = {
  name,
  avatar: true,
  classId: fit.tier,
  tier: fit.tier,
  // No "code" here: it stays in <name>.code.txt, so hand edits of "parts" do not warn "code ignored".
  parts: fit.parts.map((p) => ({
    key: p.key,
    type: p.type,
    x: p.x,
    y: p.y,
    rotation: p.rotation,
    scale: p.scale,
    twin: p.twin,
    radius: p.radius,
  })),
  fit: {
    mode,
    orient: fit.orient,
    mirror: fit.mirror,
    score: fit.score,
    scoreSource: fit.scoreSource,
    overlap: fit.overlap,
    style: options.style,
    styleMetrics: style,
    styleFlags: flagTexts,
    scale: fit.scale,
    thickenPx: fit.thickenPx,
    notes: fit.notes,
  },
  facts,
};
writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify(tank, null, 2)}\n`);
writeFileSync(join(outDir, `${name}.code.txt`), `${fit.code}\n`);

// The source as shown: flattened onto white so a dark picture reads on the dark sheet.
const shown = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
  .flatten({ background: '#ffffff' })
  .png()
  .toBuffer();
const svg = compareSvg({
  name,
  sourceDataUrl: `data:image/png;base64,${shown.toString('base64')}`,
  sourceWidth: info.width,
  sourceHeight: info.height,
  design,
  fit,
  extraLines: [
    `style ${options.style} | depth ${style.pairDepth.median} (p90 ${style.pairDepth.p90}) | deepShare ${style.deepShare} | edgeOnly ${style.edgeOnlyShare} | buried ${style.buriedShare} | gaps ${style.gapShare} | sizeCv ${style.sizeCv} | irregularity ${style.irregularity}`,
    flagTexts.length
      ? `style flags: ${flagTexts.join('; ')}`
      : 'style flags: none (inside the house range)',
  ],
});
const comparePath = join(outDir, `${name}-compare.png`);
await sharp(Buffer.from(svg)).png().toFile(comparePath);

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
console.log(
  `${name}: tier ${fit.tier} (asked ${fit.requestedTier}), IoU ${pct(fit.score.iou)} (plain ${pct(fit.scoreSource.iou)}), overlap ${pct(fit.overlap)}, ` +
    `${fit.parts.length} parts, BP ${fit.bp}/${fit.bpBudget}, ${fit.bodyCells} cells, extent ${fit.extent.toFixed(0)}/${fit.ring}`,
);
console.log(
  `  style ${options.style}: depth ${style.pairDepth.median}, deepShare ${style.deepShare}, edgeOnly ${style.edgeOnlyShare}, buried ${style.buriedShare}, gaps ${style.gapShare}, sizeCv ${style.sizeCv}, irregularity ${style.irregularity}; flags: ${flagTexts.length ? flagTexts.join('; ') : 'none'}`,
);
for (const note of fit.notes) console.log(`  note: ${note}`);
if (facts.valid.length) console.log(`  problems: ${facts.valid.join(' | ')}`);
console.log(`  ${comparePath}`);
// Quoted for the shell, so a name with a space can be pasted.
const quoted = (path: string) => `'${path.replaceAll("'", `'\\''`)}'`;
console.log(
  `  look: bun run tank:render ${quoted(join(outDir, `${name}.json`))} --out ${quoted(join(outDir, `${name}.png`))}`,
);
