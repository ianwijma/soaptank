import { expect, test } from 'bun:test';
import { editorStatsBar } from '../src/game/core/editor-stats-bar';
import { builtInRemixDraft } from '../src/game/core/remix-mark';
import type { TankPart } from '../src/game/core/types';
import { AVATARS } from '../src/game/data/catalog';
import { setScale } from '../src/game/simulation/editor-transform';
import {
  EDITOR_NAME_MAX,
  NAME_REQUIRED_MESSAGE,
  acceptsEditorName,
  editorMaxTier,
  editorSaveBlock,
  renamedTank,
  savedTankName,
} from '../src/game/simulation/editor-save';
import { PAST_EDGE_MESSAGE } from '../src/game/simulation/editor-validation';

const part = (type: number, over: Partial<TankPart> = {}): TankPart => ({
  key: String(type) + (over.key ?? ''),
  type,
  twin: '',
  x: 0,
  y: 0,
  radius: 7,
  scale: 1,
  rotation: 0,
  ...over,
});
const bubble = part(1001);
const gun = part(4001);

test('before the boss, scaling a tier 6 build up to tier 8 cannot be saved, in or out of a run', () => {
  const base = AVATARS.find((tank) => tank.id === 'A10000068')!;
  const all = { keys: base.parts.map((p) => p.key), ghosts: [] };
  const scaled = setScale([...base.parts], all, 300);
  const tier = editorStatsBar(scaled, true, 8, true).tierNumber;
  expect(tier).toBeGreaterThanOrEqual(7);
  const design = { name: 'Big', avatar: true, parts: scaled };
  // The standalone editor of a profile that has not beaten the boss: tier 6, no budget.
  const cap = editorMaxTier(0, [], 6);
  expect(cap).toBe(6);
  expect(editorSaveBlock(design, tier, cap)).toBe('Exceeds your maximum Tier.');
  // The same build in a run: the level's budget is given and the cap holds all the same.
  expect(editorSaveBlock(design, tier, 6, 1e9)).toBe('Exceeds your maximum Tier.');
  // A tank saved above the cap keeps its own tier: saving it unchanged is fine, growing it is not.
  const saved = AVATARS.find((tank) => tank.id === 'A10000078')!;
  const savedTier = editorStatsBar(saved.parts, true, 8, true).tierNumber;
  expect(savedTier).toBe(7);
  expect(editorSaveBlock(saved, savedTier, editorMaxTier(0, [], savedTier))).toBeNull();
  expect(editorSaveBlock(saved, savedTier, editorMaxTier(0, [], 6))).toBe(
    'Exceeds your maximum Tier.',
  );
  expect(editorSaveBlock(saved, 8, editorMaxTier(0, [], savedTier))).toBe(
    'Exceeds your maximum Tier.',
  );
});

test('outside a run, tier 7 and 8 builds need the first boss win; a tank saved above keeps its tier (decision 54)', () => {
  expect(editorMaxTier(1, [], 1)).toBe(6);
  expect(editorMaxTier(8, [], 1)).toBe(8);
  expect(editorMaxTier(6, ['Boss Badge'], 1)).toBe(8);
  expect(editorMaxTier(0, [], 7)).toBe(7);
  expect(editorMaxTier(0, [], 8)).toBe(8);
});

test('before the boss, a remix of a tier 7 built-in can be saved at its tier and not raised (decision 85)', () => {
  const draft = builtInRemixDraft(AVATARS.find((tank) => tank.id === 'A10000078')!);
  const tier = editorStatsBar(draft.parts, true, 8, true).tierNumber;
  expect(tier).toBe(7);
  // The editor opens with the draft's own tier as the cap, so a pre-boss profile may save it.
  const cap = editorMaxTier(0, [], draft.classId);
  expect(cap).toBeGreaterThanOrEqual(tier);
  expect(editorSaveBlock(draft, tier, cap)).toBeNull();
  // Raising it past its own tier is refused, as for any kept tier 7 or 8 tank.
  expect(editorSaveBlock(draft, tier + 1, cap)).toBe('Exceeds your maximum Tier.');
});

test('a name may hold letters, digits, space, underscore, hyphen and apostrophe, up to 25', () => {
  expect(acceptsEditorName('', "Bubble Brawler_2-b's")).toBe(true);
  expect(acceptsEditorName('Tank', 'Tank!')).toBe(false);
  expect(acceptsEditorName('Tank', 'Tänk')).toBe(false);
  expect(acceptsEditorName('', 'a'.repeat(EDITOR_NAME_MAX))).toBe(true);
  expect(acceptsEditorName('', 'a'.repeat(EDITOR_NAME_MAX + 1))).toBe(false);
  // A paste is held to the rule too: only the inserted span is looked at.
  expect(acceptsEditorName('Tank', 'Tank <b>')).toBe(false);
  expect(acceptsEditorName('Tank', 'T:newank')).toBe(false);
  // An older name keeps the punctuation it already had while the rest is edited.
  expect(acceptsEditorName('Legacy: Tank', 'Legacy: Tank 2')).toBe(true);
  expect(acceptsEditorName('Legacy: Tank', 'Legacy:')).toBe(true);
  expect(acceptsEditorName('Legacy: Tank', '')).toBe(true);
});

test('a rename takes the trimmed text; nothing left keeps the old name', () => {
  expect(renamedTank('  Brawler  ')).toBe('Brawler');
  expect(renamedTank('   ')).toBeNull();
  expect(renamedTank('')).toBeNull();
});

test('a tank is stored without spaces at the start and the end of its name (decision 224)', () => {
  expect(savedTankName(' My tank ')).toBe('My tank');
  expect(savedTankName('   Wide   ')).toBe('Wide');
  // Spaces inside the name stay as they are.
  expect(savedTankName('  My  big tank  ')).toBe('My  big tank');
  expect(savedTankName('Plain')).toBe('Plain');
  // Nothing left is for Save to refuse, as before: the block says so, a rename keeps the old name.
  expect(savedTankName('   ')).toBe('');
  const build = { avatar: false, parts: [bubble] };
  expect(editorSaveBlock({ ...build, name: '   ' }, 1, 6)).toBe(NAME_REQUIRED_MESSAGE);
  expect(editorSaveBlock({ ...build, name: ' My tank ' }, 1, 6)).toBeNull();
});

test('Save is blocked, with the words of the old save click, for a tank without a bubble', () => {
  expect(editorSaveBlock({ name: 'T', avatar: false, parts: [] }, 1, 6)).toBe(
    'You must have at least 1 bubble to save a tank',
  );
  expect(editorSaveBlock({ name: 'T', avatar: true, parts: [bubble] }, 1, 6)).toBe(
    'You must have at least 1 weapon to save an Avatar tank',
  );
});

test('a part past the edge blocks saving, whatever the tier', () => {
  const far = part(1001, { key: 'far', x: 900 });
  expect(editorSaveBlock({ name: 'T', avatar: false, parts: [bubble, far] }, 3, 6)).toBe(
    PAST_EDGE_MESSAGE,
  );
  expect(editorSaveBlock({ name: 'T', avatar: false, parts: [bubble, far] }, 6, 6)).toBe(
    PAST_EDGE_MESSAGE,
  );
  // Moved back inside, it saves.
  expect(editorSaveBlock({ name: 'T', avatar: false, parts: [bubble] }, 1, 6)).toBeNull();
});

test('a run holds a save to the level’s tier and gun points, with the old creator’s words', () => {
  const tank = { name: 'T', avatar: true, parts: [bubble, gun] };
  // Outside a run no budget is given: the gun points are not checked, the tier cap still is.
  expect(editorSaveBlock(tank, 3, 3)).toBeNull();
  expect(editorSaveBlock(tank, 3, 2)).toBe('Exceeds maximum tank size');
  // In a run the tier over the level's limit and the gun points over its budget refuse the save.
  expect(editorSaveBlock(tank, 3, 2, 99)).toBe('Exceeds maximum tank size');
  expect(editorSaveBlock(tank, 1, 2, 0)).toBe('Not enough Gun Points!');
  expect(editorSaveBlock(tank, 1, 2, 99)).toBeNull();
  // A part past the edge is named first, as it is outside a run.
  const far = part(1001, { key: 'far', x: 900 });
  expect(editorSaveBlock({ ...tank, parts: [bubble, gun, far] }, 1, 2, 99)).toBe(PAST_EDGE_MESSAGE);
});

test('an empty name blocks saving, after the build’s own problems', () => {
  expect(editorSaveBlock({ name: ' ', avatar: false, parts: [bubble, gun] }, 1, 6)).toBe(
    NAME_REQUIRED_MESSAGE,
  );
  expect(editorSaveBlock({ name: ' ', avatar: false, parts: [] }, 1, 6)).toBe(
    'You must have at least 1 bubble to save a tank',
  );
  expect(
    editorSaveBlock({ name: 'Brawler', avatar: false, parts: [bubble, gun] }, 1, 6),
  ).toBeNull();
});
