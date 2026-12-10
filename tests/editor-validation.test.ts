import { expect, test } from 'bun:test';
import type { TankPart } from '../src/game/core/types';
import { creatorEditError, CREATOR_EDIT_ERRORS } from '../src/game/simulation/editor-validation';
import {
  initialEditorSnapshots,
  appendEditorSnapshot,
  acceptedEditorParts,
  undoEditorSnapshot,
} from '../src/game/simulation/editor-history';
import { validateBuild } from '../src/game/simulation/designer';
import { affordabilityHint, paletteState } from '../src/game/simulation/editor-palette';
import { placementNote } from '../src/game/core/editor-available';
import { partById, STARTER as starter } from '../src/game/data/catalog';

test('the editor says "Tier", never "class", in what it tells the player (decision 27)', () => {
  const words = /\bclass(es)?\b/i;
  for (const message of Object.values(CREATOR_EDIT_ERRORS)) expect(message).not.toMatch(words);
  expect(CREATOR_EDIT_ERRORS[3]).toBe('Your parts require a smaller Tier.');
  expect(CREATOR_EDIT_ERRORS[4]).toBe('Your parts require a larger Tier.');
  expect(CREATOR_EDIT_ERRORS[5]).toBe('Exceeds your maximum Tier.');
  // A part with a tier limit, in the palette's hint and in the card's note.
  const limited = partById(3017)!;
  expect(limited.classCost).toBeGreaterThan(0);
  for (const reason of ['minimum-class', 'maximum-class'] as const) {
    expect(affordabilityHint(limited, reason)).toMatch(/^Requires Tier \d or (higher|lower)\.$/);
    expect(placementNote(limited, { locked: false, reason }, { budget: 99, gp: 0, bp: 0 })).toMatch(
      /^needs Tier \d or (more|less)$/,
    );
  }
  // The build check's messages (`validateBuild`) follow.
  const errors = validateBuild({ ...starter, classId: 4 }, 1, 2);
  expect(errors).toContain('This build exceeds Tier 2.');
  for (const error of errors) expect(error).not.toMatch(words);
});

const part = (type: number, key = String(type)): TankPart => ({
  key,
  type,
  twin: '',
  x: 0,
  y: 0,
  radius: 1,
  scale: 1,
  rotation: 0,
});
test('editor checks complexity before class, then GP before the later class branch', () => {
  const complex = Array.from({ length: 21 }, (_, i) => part(1502, String(i)));
  expect(creatorEditError(complex, 6, 1, -1)).toBe(6);
  expect(creatorEditError(complex.slice(1), 1, 1, 0)).toBe(0);
  expect(creatorEditError([part(4013)], 2, 1, 0)).toBe(1);
  expect(creatorEditError([part(4013)], 9, 8, 0)).toBe(2);
  expect(creatorEditError([part(4013)], 9, 8, 1)).toBe(5);
  expect(creatorEditError([part(4013)], 1, 8, 0.9)).toBe(0); // the integer conversion truncates the difference
  expect(CREATOR_EDIT_ERRORS[1]).toBe('Exceeds maximum tank size');
});
test('the complexity cap is per tier: 100 up to tier 6, 150 at tier 7, 200 at tier 8', () => {
  const bpOf = partById(1502)!.bp;
  expect(bpOf).toBe(5);
  const many = (count: number) => Array.from({ length: count }, (_, i) => part(1502, String(i)));
  // [tier, most parts that fit, one more]
  for (const [tier, cap] of [
    [1, 100],
    [6, 100],
    [7, 150],
    [8, 200],
  ]) {
    const fits = many(cap / bpOf),
      over = many(cap / bpOf + 1);
    expect(creatorEditError(fits, tier, 8, 99)).toBe(0);
    expect(creatorEditError(over, tier, 8, 99)).toBe(6);
    expect(validateBuild({ ...starter, classId: tier, parts: fits }, 6, 8)).not.toContain(
      `Exceeds maximum complexity (${cap} BP).`,
    );
    expect(validateBuild({ ...starter, classId: tier, parts: over }, 6, 8)).toContain(
      `Exceeds maximum complexity (${cap} BP).`,
    );
    expect(affordabilityHint(partById(1502)!, 'complexity', tier)).toBe(
      `Exceeds maximum complexity (${cap} BP).`,
    );
    expect(
      placementNote(
        partById(1502)!,
        { locked: false, reason: 'complexity' },
        { budget: 99, gp: 0, bp: cap, classId: tier },
      ),
    ).toBe(`${bpOf} BP over the limit`);
  }
});
test('the palette blocks a part past the tier cap, tier 7 and 8 have more room', () => {
  const base = { avatar: false, level: 6, budget: 99, gp: 0, bp: 140 };
  const piece = partById(1502)!;
  expect(paletteState(piece, { ...base, classId: 6 }).reason).toBe('complexity');
  expect(paletteState(piece, { ...base, classId: 7 }).reason).toBe(null);
  expect(paletteState(piece, { ...base, classId: 7, bp: 146 }).reason).toBe('complexity');
  expect(paletteState(piece, { ...base, classId: 8, bp: 195 }).reason).toBe(null);
});
test('reverse mount order selects class/behavior errors and permits duplicate behavior instances', () => {
  expect(creatorEditError([part(2004), part(3017)], 4, 6, 100)).toBe(4);
  expect(creatorEditError([part(3017), part(2004)], 4, 6, 100)).toBe(3);
  expect(creatorEditError([part(3017), part(6001), part(6003)], 4, 6, 100)).toBe(7);
  expect(creatorEditError([part(6001), part(6003), part(3017)], 4, 6, 100)).toBe(4);
  expect(creatorEditError([part(6001), part(6001, 'duplicate')], 1, 6, 0)).toBe(0);
  expect(creatorEditError([], 1, 1, 0)).toBe(0); // edit validation is separate from Save prerequisites
});
test('final size gate uses body radius/scale, weapon centers, inclusive rings and no sixth radius', () => {
  const body = { ...part(1001), x: 15, radius: 10, scale: 2 };
  expect(creatorEditError([body], 1, 1, 100)).toBe(0);
  expect(creatorEditError([{ ...body, x: 15.001 }], 1, 1, 100)).toBe(1);
  const weapon = { ...part(4013), x: 35, radius: 200, scale: 2 };
  expect(creatorEditError([weapon], 1, 1, 100)).toBe(0);
  expect(creatorEditError([{ ...weapon, x: 35.001 }], 1, 1, 100)).toBe(1);
  expect(creatorEditError([{ ...body, x: 1000 }], 1, 8, 100)).toBe(0);
  expect(creatorEditError([{ ...body, x: NaN }], 1, 1, 100)).toBe(0);
});
test('tiers 6 to 8 have no final ring check, as tier 6 never had one', () => {
  const far = { ...part(4013), x: 150, y: 150 }; // 212 px out: past the 175 ring of tier 6
  for (const max of [6, 7, 8]) {
    expect(creatorEditError([far], 1, max, 100)).toBe(0);
    expect(validateBuild({ ...starter, parts: [far] }, 1, max)).not.toContain(
      `Place every part inside the Tier ${max} ring.`,
    );
  }
  // Tier 5 still has its ring.
  expect(creatorEditError([far], 1, 5, 100)).toBe(1);
  // A design above the allowance is the "exceeds your Tier" error, not a ring error.
  expect(creatorEditError([], 7, 6, 100)).toBe(5);
});
test('setup/import snapshots, no-op acceptance and unlimited undo retain independent part copies', () => {
  const initial = [part(1001)];
  const loaded = initialEditorSnapshots(initial);
  initial[0].x = 99;
  expect(acceptedEditorParts(loaded)[0].x).toBe(0);
  expect(loaded).toHaveLength(2);
  expect(acceptedEditorParts(undoEditorSnapshot(loaded))).toEqual([]);
  let history = initialEditorSnapshots([]);
  history = appendEditorSnapshot(history, []);
  expect(history).toHaveLength(2);
  for (let i = 0; i < 25; i++) history = appendEditorSnapshot(history, [{ ...part(1001), x: i }]);
  expect(history).toHaveLength(27);
  const exposed = acceptedEditorParts(history);
  exposed[0].x = 999;
  expect(acceptedEditorParts(history)[0].x).toBe(24);
  for (let i = 0; i < 26; i++) history = undoEditorSnapshot(history);
  expect(history).toHaveLength(1);
  expect(acceptedEditorParts(history)).toEqual([]);
});
