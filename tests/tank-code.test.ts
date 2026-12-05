import { expect, test } from 'bun:test';
import { decodeTankCode, encodeTankCode } from '../src/game/services/tank-code';
import { AVATARS, BOSSES, ENEMIES, STARTER, difficulty } from '../src/game/data/catalog';
import { withCalculatedFields } from '../src/game/simulation/design-stats';
import { tankStats } from '../src/game/simulation/tank-stats';
import { createDecipheriv } from 'node:crypto';
test('tank code encrypt/decrypt round-trip preserves all part geometry', async () => {
  const code = await encodeTankCode(STARTER);
  expect(code.length % 32).toBe(6);
  const decoded = await decodeTankCode(code);
  expect(decoded.parts).toEqual(STARTER.parts);
  expect(decoded.name).toBe(STARTER.name);
  expect(decoded.classId).toBe(1);
});
test('invalid and truncated tank codes fail with an actionable error', async () => {
  await expect(decodeTankCode('bad')).rejects.toThrow('complete');
  await expect(decodeTankCode('abc' + '00'.repeat(16) + 'def')).rejects.toThrow();
});
test('all 75 built-in tank codes decode to their stored design', async () => {
  const builtin = [AVATARS, ENEMIES, BOSSES].flat();
  expect(builtin).toHaveLength(75);
  for (const design of builtin) {
    const decoded = await decodeTankCode(design.sourceCode!);
    // An import takes the numbers the build decides (the tier for every tank, life, reward, speed
    // and difficulty for an enemy, the tier's speed for an avatar); everything else is the stored
    // design. Difficulty is also checked by its own test below.
    const stats = tankStats({ parts: design.parts, role: design.avatar ? 'player' : 'enemy' });
    // `+ 0`: the stored formula can round to -0, which reads as 0.
    const read = { ...decoded, difficulty: decoded.difficulty + 0 };
    const expected = withCalculatedFields(design, stats);
    // An avatar's placeholder difficulty is the import's own formula, as before.
    expect(read).toEqual(design.avatar ? { ...expected, difficulty: read.difficulty } : expected);
    if (design.avatar) expect(read).toEqual({ ...design, difficulty: read.difficulty });
    expect(decoded.classId).toBe(design.classId);
  }
});

test('tank code export writes stored difficulty while import recalculates it from the design', async () => {
  const code = await encodeTankCode({ ...STARTER, difficulty: -12345 });
  const decipher = createDecipheriv(
    'aes-128-ecb',
    Buffer.from(code.slice(0, 3) + code.slice(-3) + 'm7U5kDYy5W'),
    null,
  );
  const plain = Buffer.concat([
    decipher.update(Buffer.from(code.slice(3, -3), 'hex')),
    decipher.final(),
  ]).toString();
  const header = plain.split(';')[0].split(',');
  expect(header[8]).toBe('-12345');
  expect(header[0]).toBe(STARTER.author);
  expect(header[1]).toBe(STARTER.name);
  const decoded = await decodeTankCode(code);
  expect(decoded.difficulty).toBe(difficulty(decoded));
  expect(decoded.parts).toEqual(STARTER.parts);
});
