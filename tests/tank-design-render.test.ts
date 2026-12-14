import { expect, test } from 'bun:test';
import { AVATARS, ENEMIES } from '../src/game/data/catalog';
import { editorSaveCheck } from '../src/game/simulation/editor-validation';
import {
  contactSheetSvg,
  sheetRows,
  tankLabels,
  wrapLabel,
} from '../tools/tank-design/lib/contact-sheet';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dewdropPalette } from '../src/game/render/dewdrop-palette';
import { dewdropBackground, tankSvg } from '../tools/tank-design/lib/render-svg';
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

const hexOf = (c: number) => c.toString(16).padStart(6, '0');

test('classic look is the default and draws no gradients', () => {
  const plain = tankSvg(maelstrom, { size: 300 });
  expect(tankSvg(maelstrom, { size: 300, look: 'classic', light: 0.2, side: 'enemy' })).toBe(plain);
  expect(plain).not.toContain('<defs');
  expect(plain).not.toContain('Gradient');
  const sheet = contactSheetSvg([{ design: maelstrom, labels: ['M'] }], { columns: 1, cell: 200 });
  expect(sheet).not.toContain('<defs');
  expect(sheet).toContain('fill="#16243b"');
});

test('new look draws bubbles with a body gradient, an edge, a film band and a crescent', () => {
  const svg = tankSvg(maelstrom, { size: 300, look: 'new' });
  expect(svg).toContain('<radialGradient');
  expect(svg).toContain('fill="url(#dd-');
  expect(svg).toContain('class="crescent"');
  expect(svg).toContain('stroke-linecap="round"');
  expect(svg).toContain('hsl(');
  // body, band and crescent for every ellipse
  const ellipses = tankSvg(maelstrom, { size: 300 }).match(/<ellipse/g)!.length;
  // (weapon leaves are gold rings instead: centre, ring, inner line and outer edge)
  const crescents = svg.match(/class="crescent"/g)!.length;
  const rings = svg.match(/class="weapon-ring"/g)?.length ?? 0;
  expect(crescents + rings).toBe(ellipses);
  expect(svg.match(/<ellipse/g)).toHaveLength(crescents * 2 + rings * 4);
});

test('the crescent stays up-left in sheet space whatever the part rotation', () => {
  // Direction of the crescent's middle (angle LIGHT_ANGLE) in sheet space: the group's linear map
  // under the shape matrix must be a pure scale, so the arc is not turned by the part.
  const check = (rotation: number) => {
    const design = loadTank({ parts: [{ type: 1001, x: 5, y: 3, rotation, scale: 1.3 }] }).design;
    const svg = tankSvg(design, { size: 300, look: 'new' });
    const shape = svg.match(
      /<g transform="matrix\(([^)]+)\)">(?:(?!<\/g>).)*?class="crescent" transform="matrix\(([^)]+)\)"/s,
    );
    expect(shape).not.toBeNull();
    const [a, b, c, d] = shape![1].split(' ').map(Number);
    const [ia, ib, ic, id] = shape![2].split(' ').map(Number);
    // M * G = s * I
    const s = Math.sqrt(Math.abs(a * d - b * c));
    expect(a * ia + c * ib).toBeCloseTo(s, 2);
    expect(b * ic + d * id).toBeCloseTo(s, 2);
    expect(b * ia + d * ib).toBeCloseTo(0, 2);
    expect(a * ic + c * id).toBeCloseTo(0, 2);
    return svg.match(/<path d="([^"]+)"/)![1];
  };
  // the same arc path (in the sheet-aligned frame) at every rotation
  const paths = [0, 37, 90, 200].map(check);
  expect(new Set(paths).size).toBe(1);
});

test('weapon leaves are the gold ring on every side, with the atlas gold (decision 161)', () => {
  const weapon = (rotation: number) =>
    loadTank({
      parts: [
        { type: 1001, x: 0, y: 0, rotation: 0, scale: 1 },
        { type: 2001, x: 8, y: 4, rotation, scale: 1 },
      ],
    }).design;
  for (const light of [1, 0]) {
    const pal = dewdropPalette(light);
    for (const side of ['player', 'enemy'] as const) {
      const svg = tankSvg(weapon(0), { look: 'new', light, side });
      expect(svg).toContain('class="weapon-ring"');
      expect(svg).toContain('class="weapon-lit"');
      // the ring is drawn in the weapon gold, never the side colour
      expect(svg).toContain(`stroke="#${hexOf(pal.weapon)}"`);
      expect(svg).toContain(`dw-${hexOf(pal.weapon)}-${light * 100}`);
    }
  }
  // the body part next to it stays a round Dewdrop bubble
  const svg = tankSvg(weapon(0), { look: 'new' });
  const bodyOnly = tankSvg(
    loadTank({ parts: [{ type: 1001, x: 0, y: 0, rotation: 0, scale: 1 }] }).design,
    { look: 'new' },
  );
  expect(svg.match(/class="crescent"/g)).toHaveLength(bodyOnly.match(/class="crescent"/g)!.length);
  const weaponOnly = tankSvg(
    loadTank({ parts: [{ type: 2001, x: 8, y: 4, rotation: 0, scale: 1 }] }).design,
  ).match(/<ellipse/g)!.length;
  expect(svg.match(/class="weapon-ring"/g)).toHaveLength(weaponOnly);
  // the lit side stays up-left in sheet space: the same arc at every part rotation
  const arc = (rotation: number) =>
    tankSvg(weapon(rotation), { look: 'new' }).match(
      /class="weapon-lit"[^>]*><path d="([^"]+)"/,
    )![1];
  expect(new Set([0, 37, 90, 200].map(arc)).size).toBe(1);
  // classic stays free of it
  expect(tankSvg(weapon(0), { size: 300 })).not.toContain('weapon-');
});

test('enemy side uses the enemy colour, the player side the player colour', () => {
  for (const light of [1, 0]) {
    const pal = dewdropPalette(light);
    const enemy = tankSvg(maelstrom, { look: 'new', light, side: 'enemy' });
    const player = tankSvg(maelstrom, { look: 'new', light });
    expect(enemy).toContain(`dd-${hexOf(pal.enemy)}-${light * 100}`);
    expect(enemy).not.toContain(`dd-${hexOf(pal.player)}-`);
    expect(player).toContain(`dd-${hexOf(pal.player)}-${light * 100}`);
    expect(player).not.toContain(`dd-${hexOf(pal.enemy)}-`);
  }
  const sheet = contactSheetSvg([{ design: maelstrom, labels: ['M'], side: 'enemy' as const }], {
    columns: 1,
    cell: 200,
    look: 'new',
    light: 0.5,
  });
  expect(sheet).toContain(`dd-${hexOf(dewdropPalette(0.5).enemy)}-50`);
  expect(sheet).toContain(`fill="${dewdropBackground(0.5)}"`);
});

test('the light changes the new look; --look and --light are parsed by the CLI', async () => {
  expect(tankSvg(maelstrom, { look: 'new', light: 0 })).not.toBe(
    tankSvg(maelstrom, { look: 'new', light: 1 }),
  );
  const run = (...args: string[]) =>
    Bun.spawnSync(['bun', 'tools/tank-design/render.ts', 'A10000055', ...args], {
      cwd: new URL('..', import.meta.url).pathname,
    });
  const svgOut = `${tmpdir()}/tank-design-look-${process.pid}.svg`;
  expect(run('--look', 'new', '--light', '0.5', '--out', svgOut).exitCode).toBe(0);
  const svg = readFileSync(svgOut, 'utf8');
  expect(svg).toContain(`dd-${hexOf(dewdropPalette(0.5).player)}-50`);
  expect(run('--look', 'new', '--light', '2', '--out', svgOut).exitCode).toBe(1);
  expect(run('--look', 'fancy', '--out', svgOut).exitCode).toBe(1);
  expect(run('--out', svgOut).exitCode).toBe(0);
  expect(readFileSync(svgOut, 'utf8')).not.toContain('<defs');
  rmSync(svgOut);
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
