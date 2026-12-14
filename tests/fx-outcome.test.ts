import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FxKind } from '../src/game/core/types';
import { decodeRecording } from '../tools/recorded-runs/codec';
import { fingerprint } from '../tools/recorded-runs/fingerprint';
import { createWorld } from '../tools/recorded-runs/recording';

// Recordings with combat: shots that hit, a beam, a massive shot, a healer, degrading and kills.
const RUNS = [
  'tier-1',
  'tier-3',
  'weapon-beam',
  'weapon-massive-cannon',
  'weapon-healer',
  'weapon-carrier',
  'downgrade',
];
const FRAME_LIMIT = 2500;
/** The healer's beam starts after the default limit, so that recording plays whole. */
const FRAME_LIMITS: Record<string, number> = { 'weapon-healer': Infinity };
/** Every kind a sim site can emit: each must show up in at least one recording. */
const ALL_KINDS: FxKind[] = ['hit', 'degrade', 'remove', 'pop', 'burst', 'beam'];

/** Every step's fingerprint, and what the FX channel saw, for one replay. */
function play(name: string, fx: boolean) {
  const recording = decodeRecording(
    readFileSync(join(import.meta.dir, '..', 'recordings', `${name}.run.txt`), 'utf8'),
  );
  const world = createWorld(recording.config);
  world.fxEnabled = fx;
  const prints: string[] = [];
  const kinds = new Map<FxKind, number>();
  let records = 0;
  let hitParts = 0;
  for (const frame of recording.frames.slice(0, FRAME_LIMITS[name] ?? FRAME_LIMIT)) {
    if (frame.kind === 'artwork') world.artworkFrame(frame.commands);
    else world.step(frame.input, frame.commands);
    world.drainEvents();
    for (const record of world.drainFx()) {
      records++;
      if (record.kind === 'hit' && record.part !== null) hitParts++;
      kinds.set(record.kind, (kinds.get(record.kind) ?? 0) + 1);
    }
    prints.push(fingerprint(world));
  }
  return { prints, records, kinds, hitParts };
}

test('FX records never change an outcome: every step fingerprint matches with the channel on', () => {
  const seen = new Map<FxKind, number>();
  let total = 0;
  let namedHits = 0;
  for (const name of RUNS) {
    const off = play(name, false),
      on = play(name, true);
    expect(off.records).toBe(0);
    expect(on.prints.length).toBe(off.prints.length);
    for (let i = 0; i < off.prints.length; i++)
      if (on.prints[i] !== off.prints[i]) throw new Error(`${name}: step ${i + 1} differs`);
    total += on.records;
    namedHits += on.hitParts;
    for (const [kind, n] of on.kinds) seen.set(kind, (seen.get(kind) ?? 0) + n);
  }
  console.log(`fx outcome: ${total} records, kinds`, Object.fromEntries(seen));
  expect(total).toBeGreaterThan(0);
  // Decision 155: hit records carry the struck part.
  expect(namedHits).toBeGreaterThan(0);
  for (const kind of ALL_KINDS) expect([kind, seen.get(kind) ?? 0]).not.toEqual([kind, 0]);
}, 300_000);
