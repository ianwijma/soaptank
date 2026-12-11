import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import sharp from 'sharp';
import { contactSheetSvg, tankLabels, type SheetItem } from './lib/contact-sheet';
import { tankSvg } from './lib/render-svg';
import { parseItems, parseRowBreaks } from './lib/sheet-spec';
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

/*
 * bun run tank:render <id|code|file.json> [--out x.png] [--size 512] [--ring]
 * bun run tank:render --sheet players|enemies|bosses|all --out x.png
 * bun run tank:render --ids a,b,c --out x.png      (a custom sheet)
 * bun run tank:render --files a.json,b.json --out x.png
 * Also: --facts (print the facts as JSON), --facts-out file.json, --columns n, --cell px,
 * --title text, --same-scale (the default for sheets), --items, --row-breaks.
 */

const USAGE = `Usage:
  bun run tank:render <id|code|file.json> [--out x.png] [--size 512] [--ring] [--facts]
  bun run tank:render --sheet players|enemies|bosses|all --out x.png
  bun run tank:render --ids a,b,c [--files a.json,b.json] --out x.png
  bun run tank:render --items id:Dreadnought,file:a.json,id:Eclipse [--row-breaks 1,2] --out x.png
    --items keeps the given order and mixes ids and files (a bare entry is an id; --ids and
    --files list all ids, then all files). --row-breaks lists the tank indexes (from 0) that
    start a new row on a custom sheet, e.g. 3,7 gives rows of tanks 0-2, 3-6 and 7 on.
  JSON parts: "key" names a part; "twin" is a key or an index in "parts"; twins must be
    reciprocal groups of 2 to 4 (reported in facts.valid). "mirror": true adds a copy mirrored
    across y=0 (y -> -y, rotation -> -rotation) twinned with it; a part on y=0 gets no copy.
  Facts: bodyCells (the cells the game turns into the tier) and tierRange (that tier's cell range).
  Code: --code prints the tank code (as the editor loads it); --code-out file.txt writes it.
  A tank JSON with both "code" and "parts" uses "parts"; a differing code is ignored with a
  warning on stderr.
  Options: --facts-out file.json --columns n --cell px --title text`;

const args = process.argv.slice(2);
const flags = new Map<string, string>();
const positional: string[] = [];
const BOOLEAN = new Set(['ring', 'facts', 'same-scale', 'code']);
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

function loadArg(arg: string): LoadedTank {
  const tank = arg.endsWith('.json')
    ? loadTank(JSON.parse(readFileSync(arg, 'utf8')) as object)
    : loadTank(arg);
  if (tank.warning) console.error(`warning: ${arg}: ${tank.warning}`);
  return tank;
}

async function writeImage(svg: string, out: string) {
  mkdirSync(dirname(out), { recursive: true });
  if (out.endsWith('.svg')) writeFileSync(out, svg);
  else await sharp(Buffer.from(svg)).png().toFile(out);
  console.error(`wrote ${out}`);
}

function writeJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
  console.error(`wrote ${path}`);
}

interface Entry {
  group?: TankGroup;
  name: string;
  design: LoadedTank['design'];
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
    entries.push({ name: t.name, design: t.design });
  }
  return entries;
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
  const facts = entries.map((e) => tankFacts(e.design));
  const rowBreaks: number[] = [];
  if (flag('row-breaks') && !grouped)
    rowBreaks.push(...parseRowBreaks(flag('row-breaks')!, entries.length));
  if (grouped)
    entries.forEach((e, i) => {
      if (i > 0 && (facts[i].tier !== facts[i - 1].tier || e.group !== entries[i - 1].group))
        rowBreaks.push(i);
    });
  const items: SheetItem[] = entries.map((e, i) => ({
    design: e.design,
    labels: tankLabels(e.name, facts[i]),
  }));
  const out = flag('out');
  if (out) {
    const columns = Number(flag('columns') ?? (grouped ? 8 : Math.min(3, items.length)));
    const cell = Number(flag('cell') ?? (grouped ? 230 : 420));
    const svg = contactSheetSvg(items, {
      columns,
      cell,
      rowBreaks,
      title: flag('title') ?? (flag('sheet') ? `Soap Tank ${flag('sheet')}` : undefined),
    });
    await writeImage(svg, out);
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

async function single() {
  const tank = loadArg(positional[0]);
  const facts = tankFacts(tank.design);
  const size = Number(flag('size') ?? 512);
  const ring = flag('ring') ? facts.ring : undefined;
  const out = flag('out');
  if (out) {
    const svg = tankSvg(tank.design, {
      size,
      ring,
      background: '#101a2b',
      label: tankLabels(tank.name, facts).slice(0, 3),
    });
    await writeImage(svg, out);
  }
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

if (flag('sheet') || flag('ids') || flag('files') || flag('items')) await sheet();
else if (positional.length) await single();
else if (flag('facts-out') && !positional.length) {
  writeJson(
    flag('facts-out')!,
    builtInTanks().map(({ group, design }) => ({
      id: design.id,
      name: design.name,
      group,
      facts: tankFacts(design),
    })),
  );
} else fail('Give a tank or --sheet.');
