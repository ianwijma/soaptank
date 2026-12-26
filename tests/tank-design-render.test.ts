import { expect, test } from 'bun:test';
import { AVATARS, ENEMIES } from '../src/game/data/catalog';
import { editorSaveCheck } from '../src/game/simulation/editor-validation';
import {
  contactSheetSvg,
  sheetLayout,
  sheetRingsSvg,
  sheetRows,
  tankLabels,
  wrapLabel,
} from '../tools/tank-design/lib/contact-sheet';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { tankSvg } from '../tools/tank-design/lib/render-svg';
import { parseItems, parseRowBreaks } from '../tools/tank-design/lib/sheet-spec';
import { isMirrorSymmetric, tankFacts } from '../tools/tank-design/lib/tank-facts';
import {
  builtInTanks,
  designCode,
  designFromCode,
  loadTank,
} from '../tools/tank-design/lib/tank-load';

const maelstrom = AVATARS.find((t) => t.id === 'A10000082')!;

test('loadTank resolves an id, a name, a code and a tank JSON', () => {
  const byId = loadTank('A10000082');
  expect(byId.name).toBe('Maelstrom');
  expect(byId.tier).toBe(8);
  expect(loadTank('maelstrom').design.id).toBe('A10000082');
  const byCode = loadTank(maelstrom.sourceCode!);
  expect(byCode.design.parts).toHaveLength(maelstrom.parts.length);
  expect(byCode.tier).toBe(8);
  const byJson = loadTank({ name: 'J', code: maelstrom.sourceCode });
  expect(byJson.name).toBe('J');
  expect(byJson.design.parts).toHaveLength(maelstrom.parts.length);
  const byParts = loadTank({ name: 'P', parts: [{ type: 1001 }, { type: 2001, x: 10 }] });
  expect(byParts.design.parts.map((p) => p.type)).toEqual([1001, 2001]);
  expect(() => loadTank('nonsense')).toThrow();
});

test('designCode round-trips a design through designFromCode', () => {
  const back = designFromCode(designCode(maelstrom));
  expect(back.avatar).toBe(true);
  expect(back.parts).toHaveLength(maelstrom.parts.length);
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;
  maelstrom.parts.forEach((p, i) => {
    const q = back.parts[i];
    expect(q.type).toBe(p.type);
    expect(near(q.x, p.x) && near(q.y, p.y)).toBe(true);
    expect(near(q.scale, p.scale)).toBe(true);
    // rotations are folded, so compare modulo a full turn
    const turn = Math.abs(q.rotation - p.rotation) % 360;
    expect(Math.min(turn, 360 - turn) <= 0.01).toBe(true);
    expect(q.twin === '').toBe(p.twin === '');
  });
  expect(designCode(back)).toBe(designCode(maelstrom));
});

test('a tank JSON with both parts and code uses the parts and warns when they differ', () => {
  const other = AVATARS.find((t) => t.id !== maelstrom.id)!;
  const parts = [{ type: 1001 }, { type: 2001, x: 10 }];
  const both = loadTank({ name: 'B', code: maelstrom.sourceCode, parts });
  expect(both.design.parts.map((p) => p.type)).toEqual([1001, 2001]);
  expect(both.warning).toContain('code ignored, parts used');
  const same = loadTank({ name: 'S', code: designCode(both.design), parts });
  expect(same.warning).toBeUndefined();
  expect(loadTank({ name: 'O', code: other.sourceCode, parts }).warning).toBeDefined();
});

test('tankFacts counts a built-in tank and finds it valid', () => {
  // Manta: the one new tier 7 tank whose extent stays inside the tier ring (most tier 8 ones do not).
  const f = tankFacts(AVATARS.find((t) => t.id === 'A10000078')!);
  expect(f.tier).toBe(7);
  expect(f.parts).toBe(76);
  expect(f.bodyParts + Object.values(f.weapons).reduce((a, b) => a + b, 0)).toBe(f.parts);
  expect(f.bp).toBeLessThanOrEqual(f.bpCap);
  expect(f.gp).toBeLessThanOrEqual(f.gpCap);
  expect(f.extent).toBeLessThanOrEqual(f.ring);
  expect(f.valid).toEqual([]);
  expect(Object.keys(f.bodyTypes).length).toBeGreaterThan(0);
});

test('facts use the editor Save check: a weapon at x = 283.54 is not valid', () => {
  const manta = AVATARS.find((t) => t.id === 'A10000078')!;
  const moved = {
    ...manta,
    parts: manta.parts.map((p) => (p.type >= 2000 ? { ...p, x: 283.54 } : p)),
  };
  const f = tankFacts(moved);
  expect(f.maxCentre).toBe(283.5);
  const check = editorSaveCheck(moved.parts, f.tier, 8);
  expect(check.blocked).toBe(true);
  expect(f.valid.join()).toContain(check.message);
  expect(tankFacts(manta).valid).toEqual([]);
});

test('every built-in tank has facts, and the checked ones are valid', () => {
  const all = builtInTanks();
  expect(all).toHaveLength(90);
  for (const { design } of all.filter((t) => t.design.avatar && t.design.classId >= 7))
    expect(tankFacts(design).valid).toEqual([]);
});

test('isMirrorSymmetric tells a mirrored tank from a lopsided one', () => {
  const part = (y: number) => ({ ...maelstrom.parts[0], x: 5, y });
  expect(isMirrorSymmetric([part(4), part(-4)])).toBe(true);
  expect(isMirrorSymmetric([part(4)])).toBe(false);
  expect(isMirrorSymmetric([])).toBe(true);
});

test('tankSvg is a standalone svg with bubbles, a ring, a label and a fixed scale', () => {
  const svg = tankSvg(ENEMIES[0], {
    size: 300,
    ring: 55,
    label: ['Hello <b>'],
    background: '#000',
  });
  expect(svg.startsWith('<svg')).toBe(true);
  expect(svg).toContain('width="300"');
  expect(svg).toContain('<ellipse');
  expect(svg).toContain('matrix(');
  expect(svg).toContain('<circle');
  expect(svg).toContain('Hello &lt;b&gt;');
  expect(tankSvg(ENEMIES[0], { size: 300, pxPerUnit: 2 })).toContain('scale(2)');
  expect(tankSvg(ENEMIES[0], { pxPerUnit: 2 })).not.toContain('<circle');
});

test('the drawing is flat: no gradients', () => {
  const plain = tankSvg(maelstrom, { size: 300 });
  expect(plain).not.toContain('<defs');
  expect(plain).not.toContain('Gradient');
  const sheet = contactSheetSvg([{ design: maelstrom, labels: ['M'] }], { columns: 1, cell: 200 });
  expect(sheet).not.toContain('<defs');
  expect(sheet).toContain('fill="#16243b"');
});

test('the CLI writes the picture', () => {
  const svgOut = `${tmpdir()}/tank-design-render-${process.pid}.svg`;
  const run = Bun.spawnSync(['bun', 'tools/tank-design/render.ts', 'A10000055', '--out', svgOut], {
    cwd: new URL('..', import.meta.url).pathname,
  });
  expect(run.exitCode).toBe(0);
  expect(readFileSync(svgOut, 'utf8')).toContain('<ellipse');
  rmSync(svgOut);
});

test('a wrong input is one line and no file; an unknown flag shows the usage', () => {
  const out = `${tmpdir()}/tank-design-render-${process.pid}.png`;
  const cli = (...args: string[]) => {
    const run = Bun.spawnSync(['bun', 'tools/tank-design/render.ts', ...args, '--out', out], {
      cwd: new URL('..', import.meta.url).pathname,
    });
    return { code: run.exitCode, text: run.stderr.toString().trim() };
  };
  const missing = cli('nothing-here.json');
  expect(missing.code).toBe(1);
  expect(missing.text.split('\n')).toHaveLength(1);
  expect(missing.text).toStartWith('nothing-here.json: ');
  const unknown = cli('A10000055', '--bogus');
  expect(unknown.code).toBe(1);
  expect(unknown.text).toContain('Unknown option --bogus.');
  expect(unknown.text).toContain('Usage:');
  expect(existsSync(out)).toBe(false);
});

test('a sheet without shapes keeps its layout, rings and labels', () => {
  const items = [{ design: maelstrom, labels: ['M'], ring: 100 }];
  const options = { columns: 1, cell: 200 };
  const bare = contactSheetSvg(items, { ...options, shapes: false, background: 'none' });
  expect(bare).not.toContain('<ellipse');
  expect(bare).not.toContain('<rect');
  expect(bare).toContain('<circle');
  expect(bare).toContain('>M</text>');
  const [cell] = sheetLayout(items, options).cells;
  expect(bare).toContain(`<svg x="${cell!.drawX}" y="${cell!.drawY}" width="200"`);
  expect(sheetRingsSvg(items, options)).not.toContain('<text');
});

test('sheetRows wraps by columns and starts rows at the breaks', () => {
  expect(sheetRows(5, 3)).toEqual([
    [0, 1, 2],
    [3, 4],
  ]);
  expect(sheetRows(5, 4, [2])).toEqual([
    [0, 1],
    [2, 3, 4],
  ]);
});

test('wrapLabel wraps and shortens', () => {
  expect(wrapLabel('aa bb cc', 5)).toEqual(['aa bb', 'cc']);
  expect(wrapLabel('abcdefghij', 4)).toEqual(['abc…']);
});

test('contactSheetSvg lays out every tank with its labels at one scale', () => {
  const items = [AVATARS[0], AVATARS[1], maelstrom].map((design) => ({
    design,
    labels: tankLabels(design.name, tankFacts(design)),
  }));
  const svg = contactSheetSvg(items, { columns: 2, cell: 200, title: 'T', rowBreaks: [2] });
  expect(svg.match(/<g transform="translate/g)).toHaveLength(3);
  expect(svg).toContain('Maelstrom');
  expect(svg).toContain('T8 · 41 parts');
  expect(svg).toContain('GP 48/48');
  expect(svg.match(/scale\(([\d.]+)\)/g)!.length).toBe(3);
  expect(new Set(svg.match(/scale\(([\d.]+)\)/g)).size).toBe(1);
});

test('facts report bodyCells and the cell range of the tier', () => {
  const f = tankFacts(maelstrom);
  expect(f.bodyCells).toBeGreaterThanOrEqual(f.tierRange.min);
  if (f.tierRange.max !== null) expect(f.bodyCells).toBeLessThanOrEqual(f.tierRange.max);
  expect(tankFacts(AVATARS[0]).tierRange.min).toBe(0);
});

test('JSON parts keep keys and resolve twins by key or index', () => {
  const t = loadTank({
    parts: [
      { key: 'a', type: 1001, y: 5, twin: 'b' },
      { key: 'b', type: 1001, y: -5, twin: 0 },
      { type: 2001, x: 8 },
    ],
  });
  expect(t.design.parts.slice(0, 2).map((p) => [p.key, p.twin])).toEqual([
    ['a', 'b'],
    ['b', 'a'],
  ]);
  expect(tankFacts(t.design).valid).toEqual([]);
});

test('a wrong or one-sided twin shows up in facts.valid', () => {
  const bad = (twin: string | number) =>
    tankFacts(loadTank({ parts: [{ type: 1001, twin }, { type: 1001 }] }).design).valid;
  expect(bad('nope').join()).toContain('not a part');
  expect(bad(7).join()).toContain('not a part');
  expect(bad(1).join()).toContain('does not return');
  expect(bad(0).join()).toContain('own twin');
});

test('mirror adds a twinned copy across y=0 and skips parts on the axis', () => {
  const t = loadTank({
    parts: [
      { type: 1001, x: 3, y: 6 },
      { type: 2001, x: 8, y: 4, rotation: 30, mirror: true },
      { type: 1001, mirror: true },
    ],
  });
  const p = t.design.parts;
  expect(p).toHaveLength(4);
  expect(p[1].key).toBe('part-1');
  expect(p[2]).toMatchObject({ key: 'part-1-mirror', y: -4, rotation: -30, twin: 'part-1' });
  expect(p[1].twin).toBe('part-1-mirror');
  expect(p[3].twin).toBe('');
  expect(tankFacts(t.design).valid).toEqual([]);
  expect(() => loadTank({ parts: [{ type: 1001, y: 2, mirror: true, twin: 0 }] })).toThrow();
});

test('extent counts the radius of body parts but only the centre of weapons', () => {
  const body = tankFacts(loadTank({ parts: [{ type: 1005, x: 10 }] }).design).extent;
  const weapon = tankFacts(loadTank({ parts: [{ type: 1001 }, { type: 2001, x: 10 }] }).design);
  expect(body).toBeGreaterThan(10);
  expect(weapon.extent).toBe(
    Math.max(10, tankFacts(loadTank({ parts: [{ type: 1001 }] }).design).extent),
  );
});

test('animated parts are counted in facts and the label; labels and rings draw on the sheet', () => {
  const design = loadTank({
    parts: [{ type: 1001 }, { type: 1503, x: 10 }, { type: 1505, x: 20 }, { type: 2001, x: 5 }],
  }).design;
  const facts = tankFacts(design);
  expect(facts.animatedParts).toBe(2);
  expect(tankLabels('X', facts, undefined, 'A (round 2)')[0]).toBe('A (round 2) · X');
  expect(tankLabels('X', facts)[1]).toContain('4 parts · 2 animated');
  expect(tankLabels('X', tankFacts(loadTank({ parts: [{ type: 1001 }] }).design))[1]).not.toContain(
    'animated',
  );
  const plain = contactSheetSvg([{ design, labels: ['X'] }], { columns: 1, cell: 200 });
  expect(plain).not.toContain('stroke-dasharray');
  const ringed = contactSheetSvg([{ design, labels: ['X'], ring: facts.ring, square: 283.5 }], {
    columns: 1,
    cell: 200,
  });
  expect(ringed).toContain('<circle');
  expect(ringed).toContain('<rect x="-283.5"');
});

test('parseItems keeps order and kinds; parseRowBreaks validates', () => {
  expect(parseItems('id:Manta, file:/a/x.json,Maelstrom')).toEqual([
    { kind: 'id', value: 'Manta' },
    { kind: 'file', value: '/a/x.json' },
    { kind: 'id', value: 'Maelstrom' },
  ]);
  expect(() => parseItems('file:')).toThrow();
  expect(parseItems('id:The Forsaken@ref, file:/a/p.json@A (round 2)')).toEqual([
    { kind: 'id', value: 'The Forsaken', label: 'ref' },
    { kind: 'file', value: '/a/p.json', label: 'A (round 2)' },
  ]);
  expect(() => parseItems('@x')).toThrow();
  expect(parseRowBreaks('7,3,3', 9)).toEqual([3, 7]);
  expect(() => parseRowBreaks('0', 5)).toThrow();
  expect(() => parseRowBreaks('5', 5)).toThrow();
  expect(() => parseRowBreaks('x', 5)).toThrow();
});
