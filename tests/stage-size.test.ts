import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { SIMULATION_BOX, VISIBLE_AREA } from '../src/game/core/constants';
import paint from '../src/game/data/main-background.json';

// The simulation box and the visible area start at the same size, but they are two separate
// numbers so one can change without the other (docs/v2-plan.md, section 5, phase 4).
const root = resolve(import.meta.dir, '..');

test.each([
  ['SIMULATION_BOX', SIMULATION_BOX],
  ['VISIBLE_AREA', VISIBLE_AREA],
])('%s is 550×450 around its centre', (_name, box) => {
  expect(box).toEqual({ width: 550, height: 450, cx: 275, cy: 225 });
  expect(Number(box.width)).toBe(2 * Number(box.cx));
  expect(Number(box.height)).toBe(2 * Number(box.cy));
});

test('the simulation box and the visible area are two distinct objects', () => {
  expect(SIMULATION_BOX).not.toBe(VISIBLE_AREA);
});

function* sourceFiles(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(path);
    else if (/\.tsx?$/.test(entry.name)) yield path;
  }
}

const constantsFile = join(root, 'src', 'game', 'core', 'constants.ts');
const dataDirectory = join(root, 'src', 'game', 'data');
const allSources = [...sourceFiles(join(root, 'src'))];
const relative = (file: string) => file.slice(root.length + 1).replaceAll('\\', '/');

test('the deprecated STAGE is gone from all of src', () => {
  const offenders = allSources.filter((file) => /\bSTAGE\b/.test(readFileSync(file, 'utf8')));
  expect(offenders.map(relative)).toEqual([]);
});

// Numbers that equal a stage size but are not the stage size, or that belong to screens workstream
// E replaces. Each entry names the values allowed in that file; an entry that matches nothing fails.
type Allowed = { file: string; values: number[]; reason: string };
const REPLACED_IN_E = 'replaced in workstream E';
const allowedNumbers: Allowed[] = [
  { file: 'src/components/creator-save-dialog.tsx', values: [550, 450], reason: REPLACED_IN_E },
  { file: 'src/components/creator-alert.tsx', values: [550, 450], reason: REPLACED_IN_E },
  { file: 'src/components/creator-guide.tsx', values: [550, 450], reason: REPLACED_IN_E },
  { file: 'src/components/stage-pointer.ts', values: [550], reason: REPLACED_IN_E },
  { file: 'src/components/viewer-highlights.ts', values: [550, 450], reason: REPLACED_IN_E },
  { file: 'src/components/tank-viewer-art.tsx', values: [550, 275], reason: REPLACED_IN_E },
  {
    file: 'src/components/upgrade-artwork.ts',
    values: [550],
    reason: '550 art square, not the stage size',
  },
  {
    file: 'src/game/core/pause-motion.ts',
    values: [275],
    reason: 'pause layout position of the Play button, not the stage size',
  },
];

const stageNumbers = new Set([550, 450, 275, 225]);
const stageText = /\b(550|450|275|225)(px)?\b/g;

function literalHits(file: string): Set<number> {
  const source = readFileSync(file, 'utf8');
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const hits = new Set<number>();
  const visit = (node: ts.Node) => {
    if (ts.isNumericLiteral(node) && stageNumbers.has(Number(node.text)))
      hits.add(Number(node.text));
    else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    )
      for (const match of node.text.matchAll(stageText)) hits.add(Number(match[1]));
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return hits;
}

test('no bare stage number outside the constants, the data and the allow-list', () => {
  const problems: string[] = [];
  const seen = new Map<string, Set<number>>();
  for (const file of allSources) {
    if (file === constantsFile || file.startsWith(dataDirectory + '/')) continue;
    const hits = literalHits(file);
    if (hits.size) seen.set(relative(file), hits);
  }
  for (const [file, hits] of seen) {
    const allowed = allowedNumbers.find((entry) => entry.file === file)?.values ?? [];
    for (const value of hits)
      if (!allowed.includes(value)) problems.push(`${file} has ${value}; use the named sizes`);
  }
  for (const entry of allowedNumbers)
    for (const value of entry.values)
      if (!seen.get(entry.file)?.has(value))
        problems.push(`allow-list entry is stale: ${entry.file} no longer has ${value}`);
  expect(problems).toEqual([]);
});

const css = readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
);
const cssRules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
  selector: match[1].slice(match[1].lastIndexOf(';') + 1).trim(),
  body: match[2],
}));

test(':root carries the visible area, equal to VISIBLE_AREA', () => {
  const declared = cssRules
    .filter((rule) => rule.selector === ':root')
    .map((rule) => rule.body)
    .join(';');
  expect(declared).toContain(`--visible-width: ${VISIBLE_AREA.width}px;`);
  expect(declared).toContain(`--visible-height: ${VISIBLE_AREA.height}px;`);
  expect(declared).toContain(`--visible-ratio: ${VISIBLE_AREA.width} / ${VISIBLE_AREA.height};`);
  // Declared once in the whole file, so no later rule can set another size.
  for (const name of ['--visible-width', '--visible-height', '--visible-ratio'])
    expect(css.split(`${name}:`).length - 1).toBe(1);
});

// The stylesheet's gradients and the background canvas's are one picture: the same two end colours,
// so there is no step where the canvas (the box's rectangle, grown to the window) ends.
test('the gradients behind the stage have the colours of the background canvas', () => {
  const stops = paint.fill.stops.filter(
    (stop, i, all) => i === 0 || stop.ratio !== all[i - 1].ratio,
  );
  const colours = stops.slice(0, 2).map((stop) => `rgb(${stop.color.join(' ')})`);
  expect(colours).toEqual(['rgb(7 163 180)', 'rgb(6 61 96)']);
  for (const selector of ['.stage-frame', '.stage-background']) {
    const body = cssRules.find(
      (rule) => rule.selector === selector && rule.body.includes('gradient'),
    )?.body;
    expect(body).toBeDefined();
    const found = [...body!.matchAll(/rgb\([^)]*\)/g)].map((match) => match[0]);
    expect(found).toEqual(colours);
  }
});

test('the window view the stylesheet lays out follows the stage scale, and the game is at the draw size', () => {
  const shell = cssRules.find((rule) => rule.selector === '.site-shell[data-window-view]')!.body;
  expect(shell).toContain('--view-width: calc(100dvw / var(--stage-fit));');
  expect(shell).toContain('--view-height: calc(100dvh / var(--stage-fit));');
  expect(shell).toContain('--view-left: calc((var(--view-width) - var(--visible-width)) / 2);');
  expect(shell).toContain('--view-top: calc((var(--view-height) - var(--visible-height)) / 2);');
  expect(
    cssRules.find((rule) => rule.selector === ".site-shell[data-stage-scale='draw']")?.body,
  ).toContain('--stage-fit: var(--draw-size);');
  // The stage box is not clipped (the canvases reach past it); the frame clips at the window.
  expect(cssRules.find((rule) => rule.selector === '.stage-space')!.body).toContain(
    'overflow: visible;',
  );
  expect(cssRules.find((rule) => rule.selector === '.stage-frame')!.body).toContain(
    'overflow: clip;',
  );
});

test('everything that must cover the window is placed from the view, not from the box', () => {
  for (const selector of [
    '.main-background',
    '.game-canvas canvas',
    '.main-flashes',
    '.modal-scrim',
    '.dim-layer.upgrade-dim',
  ]) {
    const body = cssRules.find((rule) => rule.selector === selector)?.body ?? '';
    expect(body).toContain('var(--view-width)');
    expect(body).toContain('var(--view-height)');
    expect(body).toContain('var(--view-left)');
    expect(body).toContain('var(--view-top)');
  }
});

// CSS rules outside :root that keep a bare stage number.
type AllowedRule = { selector: string; values: number[]; reason: string };
const allowedRules: AllowedRule[] = [
  {
    selector: '.edit-hit',
    values: [550],
    reason: 'parks a button off stage; not the stage size',
  },
  {
    selector: '.upgrade-tank-art',
    values: [550, 275],
    reason: '550 art square centred on its middle, not the stage size',
  },
  {
    selector: '.viewer-tank-art',
    values: [550, 275],
    reason: '550 art square; replaced in workstream E',
  },
  { selector: '.creator-guide > svg', values: [550, 450], reason: REPLACED_IN_E },
  { selector: '.creator-alert > svg', values: [550, 450], reason: REPLACED_IN_E },
];

test('globals.css keeps no bare stage number outside :root and the allow-list', () => {
  const problems: string[] = [];
  const seen = new Map<string, Set<number>>();
  for (const rule of cssRules) {
    if (rule.selector === ':root') continue;
    for (const match of rule.body.matchAll(/(?<![\w.])(550|450|275|225)px\b/g)) {
      const set = seen.get(rule.selector) ?? new Set<number>();
      set.add(Number(match[1]));
      seen.set(rule.selector, set);
    }
  }
  for (const [selector, values] of seen) {
    const allowed = allowedRules.find((entry) => entry.selector === selector)?.values ?? [];
    for (const value of values)
      if (!allowed.includes(value)) problems.push(`${selector} has ${value}px; use the properties`);
  }
  for (const entry of allowedRules)
    for (const value of entry.values)
      if (!seen.get(entry.selector)?.has(value))
        problems.push(`allow-list entry is stale: ${entry.selector} no longer has ${value}px`);
  expect(problems).toEqual([]);
});
