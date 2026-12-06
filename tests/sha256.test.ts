import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { sha256Hex } from '../src/game/core/sha256';

test('SHA-256 gives the published answers', () => {
  expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
});

test('SHA-256 agrees with the platform on texts of every length around a block', () => {
  for (let length = 0; length <= 200; length++) {
    const text = Array.from({ length }, (_, i) =>
      String.fromCharCode(32 + ((i * 7 + length) % 95)),
    ).join('');
    expect(sha256Hex(text)).toBe(createHash('sha256').update(text).digest('hex'));
  }
  const long = 'a'.repeat(100000);
  expect(sha256Hex(long)).toBe(createHash('sha256').update(long).digest('hex'));
});

test('only ASCII text is hashed', () => {
  expect(() => sha256Hex('é')).toThrow('ASCII');
});
