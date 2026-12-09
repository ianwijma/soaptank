import { afterEach, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  holdKeptNotes,
  onKeptNote,
  queueKeptNote,
  resetKeptNotes,
} from '../src/game/services/kept-notes';

// Decision 209: the one-time note is queued by the one function that turns a held subscription into
// a kept own tank, so no path can skip it. These tests pin the queue itself and that no code
// outside that function converts.

const later = () => new Promise((resolve) => setTimeout(resolve, 0));
afterEach(resetKeptNotes);

describe('the kept-tank note queue', () => {
  test('names queued in the same tick are one note', async () => {
    const told: string[][] = [];
    onKeptNote((names) => told.push(names));
    queueKeptNote(['A']);
    queueKeptNote(['B', 'C']);
    await later();
    expect(told).toEqual([['A', 'B', 'C']]);
  });

  test('nothing queued is nothing told', async () => {
    const told: string[][] = [];
    onKeptNote((names) => told.push(names));
    queueKeptNote([]);
    await later();
    expect(told).toEqual([]);
  });

  test('a hold keeps the names for one note until it is released, however long the pass takes', async () => {
    const told: string[][] = [];
    onKeptNote((names) => told.push(names));
    const release = holdKeptNotes();
    queueKeptNote(['A']);
    await later();
    queueKeptNote(['B']);
    await later();
    expect(told).toEqual([]);
    release();
    release();
    await later();
    expect(told).toEqual([['A', 'B']]);
  });

  test('two holds at once: the note comes when both are released', async () => {
    const told: string[][] = [];
    onKeptNote((names) => told.push(names));
    const first = holdKeptNotes();
    const second = holdKeptNotes();
    queueKeptNote(['A']);
    first();
    await later();
    expect(told).toEqual([]);
    second();
    await later();
    expect(told).toEqual([['A']]);
  });

  test('names queued before a listener exists wait for it, and are told once', async () => {
    queueKeptNote(['A']);
    await later();
    const told: string[][] = [];
    const off = onKeptNote((names) => told.push(names));
    await later();
    expect(told).toEqual([['A']]);
    off();
    queueKeptNote(['B']);
    await later();
    expect(told).toEqual([['A']]);
  });
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('every path that keeps a removed tank goes through keepAndTell', () => {
  test('keepRemovedProfile is called by no source file but its own, and keepAndTell by the two paths', () => {
    const callers = (needle: RegExp) =>
      sources(join(import.meta.dir, '..', 'src'))
        .filter((path) => needle.test(readFileSync(path, 'utf8')))
        .map((path) => path.slice(path.indexOf('src/')))
        .sort();
    // Calls (not the import list or a comment): the name followed by an opening bracket, outside the
    // function's own file.
    expect(
      callers(/keepRemovedProfile\(/).filter(
        (path) => path !== 'src/game/services/workshop-removed.ts',
      ),
    ).toEqual([]);
    expect(callers(/keepAndTell\(/)).toEqual([
      'src/components/game-shell.tsx',
      'src/game/services/subscription-sync.ts',
      'src/game/services/workshop-removed.ts',
    ]);
  });
});
