import { describe, expect, test } from 'bun:test';
import {
  EDITOR_BP_CAP,
  editorStatsBar,
  meterShare,
  type EditorMeter,
} from '../src/game/core/editor-stats-bar';
import { newEditorRequested } from '../src/game/core/editor-layout';
import type { TankPart } from '../src/game/core/types';
import { costs, STARTER } from '../src/game/data/catalog';
import { creatorBudget } from '../src/game/simulation/editor-validation';
import { tankStats, usableFromLevel } from '../src/game/simulation/tank-stats';
import { distanceToNextTier } from '../src/game/core/tiers';

const part = (type: number, key: string): TankPart => ({
  key,
  type,
  twin: '',
  x: 0,
  y: 0,
  radius: 7,
  rotation: 0,
  scale: 1,
});

describe('the new editor stats bar', () => {
  test('an empty enemy tank starts at the bottom of every number', () => {
    const bar = editorStatsBar([], false, 6);
    expect(bar.gp).toEqual({ used: 0, allowed: creatorBudget(1, 6, false), over: false });
    expect(bar.bp).toEqual({ used: 0, allowed: EDITOR_BP_CAP, over: false });
    expect(bar.tier).toBe('Tier 1');
    // Only a player-role design has a level to be usable from.
    expect(bar.usableFrom).toBe('—');
  });

  test('a player tank reads the numbers tankStats and the catalog give', () => {
    const parts = STARTER.parts,
      stats = tankStats({ parts, role: 'player' }),
      bar = editorStatsBar(parts, true, 6),
      toNext = distanceToNextTier(stats.size);
    expect(STARTER.avatar).toBe(true);
    expect(bar.tier).toBe(`Tier ${stats.tier}`);
    expect(bar.tierNumber).toBe(stats.tier);
    expect(bar.health).toBe(String(stats.health));
    expect(bar.gp.used).toBe(costs(parts).gp);
    expect(bar.bp.used).toBe(costs(parts).bp);
    expect(bar.gp.allowed).toBe(creatorBudget(stats.tier, 6, true));
    expect(bar.speed).toBe(`${Math.round(stats.speed * 100)}%`);
    expect(bar.turnRate).toBe(String(stats.turnRate));
    expect(bar.difficulty).toBe(String(stats.difficulty));
    expect(bar.size).toBe(
      `${stats.size} · ${toNext === null ? 'largest tier' : `${toNext} to Tier ${stats.tier + 1}`}`,
    );
    const usable = usableFromLevel(stats.tier, parts);
    expect(bar.usableFrom).toBe(usable === null ? 'No level' : String(usable));
  });

  test('an enemy tank shows its speed as the plain number, not a percent', () => {
    const bar = editorStatsBar(STARTER.parts, false, 6),
      stats = tankStats({ parts: STARTER.parts, role: 'enemy' });
    expect(bar.speed).toBe(String(Math.round(stats.speed * 100) / 100));
    expect(bar.speed).not.toContain('%');
  });

  test('a build over a limit says so', () => {
    const heavy = Array.from({ length: 30 }, (_, i) => part(4013, `w${i}`)),
      bar = editorStatsBar(heavy, true, 6);
    expect(bar.gp.used).toBeGreaterThan(bar.gp.allowed);
    expect(bar.gp.over).toBe(true);
    expect(bar.bp.used).toBeGreaterThan(EDITOR_BP_CAP);
    expect(bar.bp.over).toBe(true);
  });

  test('the allowed gun points follow the level and how the tank is used', () => {
    const parts = STARTER.parts;
    expect(editorStatsBar(parts, true, 1).gp.allowed).toBeLessThanOrEqual(
      editorStatsBar(parts, true, 6).gp.allowed,
    );
    // An enemy-role design played as the player's tank in a run gets the player's allowance.
    expect(editorStatsBar(parts, false, 3, true).gp.allowed).toBe(
      editorStatsBar(parts, true, 3).gp.allowed,
    );
  });

  test('a meter fills up to its limit and no further', () => {
    const meter = (used: number, allowed: number): EditorMeter => ({
      used,
      allowed,
      over: used > allowed,
    });
    expect(meterShare(meter(0, 20))).toBe(0);
    expect(meterShare(meter(5, 20))).toBe(0.25);
    expect(meterShare(meter(20, 20))).toBe(1);
    expect(meterShare(meter(30, 20))).toBe(1);
    expect(meterShare(meter(0, 0))).toBe(0);
    expect(meterShare(meter(2, 0))).toBe(1);
  });
});

describe('the development switch', () => {
  test('only ?layout=new on an address of the frame asks for the new editor', () => {
    expect(newEditorRequested('/editor', '?layout=new')).toBe(true);
    expect(newEditorRequested('/editor/', '?tank=a&layout=new')).toBe(true);
    // An edit in a run is opened from the start page, which is not the editor's address.
    for (const path of ['/', '/library', '/arena'])
      expect(newEditorRequested(path, '?layout=new')).toBe(true);
    expect(newEditorRequested('/editor', '')).toBe(false);
    expect(newEditorRequested('/editor', '?layout=old')).toBe(false);
    expect(newEditorRequested('/editor', '?layout=')).toBe(false);
    expect(newEditorRequested('/editor', '?LAYOUT=new')).toBe(false);
    // A path the frame has no area for never shows it.
    expect(newEditorRequested('/other', '?layout=new')).toBe(false);
  });
});
