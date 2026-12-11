import { expect, test } from 'bun:test';
import { AVATARS, ENEMIES } from '../src/game/data/catalog';
import {
  contactSheetSvg,
  sheetRows,
  tankLabels,
  wrapLabel,
} from '../tools/tank-design/lib/contact-sheet';
import { tankSvg } from '../tools/tank-design/lib/render-svg';
import { isMirrorSymmetric, tankFacts } from '../tools/tank-design/lib/tank-facts';
import { builtInTanks, loadTank } from '../tools/tank-design/lib/tank-load';

const eclipse = AVATARS.find((t) => t.id === 'A10000074')!;

test('loadTank resolves an id, a name, a code and a tank JSON', () => {
  const byId = loadTank('A10000074');
  expect(byId.name).toBe('Eclipse');
  expect(byId.tier).toBe(8);
  expect(loadTank('eclipse').design.id).toBe('A10000074');
  const byCode = loadTank(eclipse.sourceCode!);
  expect(byCode.design.parts).toHaveLength(eclipse.parts.length);
  expect(byCode.tier).toBe(8);
  const byJson = loadTank({ name: 'J', code: eclipse.sourceCode });
  expect(byJson.name).toBe('J');
  expect(byJson.design.parts).toHaveLength(eclipse.parts.length);
  const byParts = loadTank({ name: 'P', parts: [{ type: 1001 }, { type: 2001, x: 10 }] });
  expect(byParts.design.parts.map((p) => p.type)).toEqual([1001, 2001]);
  expect(() => loadTank('nonsense')).toThrow();
});

test('tankFacts counts a built-in tank and finds it valid', () => {
  const f = tankFacts(eclipse);
  expect(f.tier).toBe(8);
  expect(f.parts).toBe(51);
  expect(f.bodyParts + Object.values(f.weapons).reduce((a, b) => a + b, 0)).toBe(f.parts);
  expect(f.bp).toBeLessThanOrEqual(f.bpCap);
  expect(f.gp).toBeLessThanOrEqual(f.gpCap);
  expect(f.extent).toBeLessThanOrEqual(f.ring);
  expect(f.valid).toEqual([]);
  expect(Object.keys(f.bodyTypes).length).toBeGreaterThan(0);
});

test('every built-in tank has facts, and the checked ones are valid', () => {
  const all = builtInTanks();
  expect(all).toHaveLength(88);
  for (const { design } of all.filter((t) => t.design.avatar && t.design.classId >= 7))
    expect(tankFacts(design).valid).toEqual([]);
});

test('isMirrorSymmetric tells a mirrored tank from a lopsided one', () => {
  const part = (y: number) => ({ ...eclipse.parts[0], x: 5, y });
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
  const items = [AVATARS[0], AVATARS[1], eclipse].map((design) => ({
    design,
    labels: tankLabels(design.name, tankFacts(design)),
  }));
  const svg = contactSheetSvg(items, { columns: 2, cell: 200, title: 'T', rowBreaks: [2] });
  expect(svg.match(/<g transform="translate/g)).toHaveLength(3);
  expect(svg).toContain('Eclipse');
  expect(svg).toContain('T8 · 51 parts');
  expect(svg).toContain('GP 48/48');
  expect(svg.match(/scale\(([\d.]+)\)/g)!.length).toBe(3);
  expect(new Set(svg.match(/scale\(([\d.]+)\)/g)).size).toBe(1);
});
