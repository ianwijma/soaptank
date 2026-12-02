import { expect, test } from 'bun:test';
import { encodeTankCode } from '../src/game/services/tank-code';
import { STARTER } from '../src/game/data/catalog';

const FIXED_BYTES = [0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc];
/** Recorded from the encoder before the format interface existed. */
const GOLDEN =
  '1235da44040bc502b6c07b9dba3e2aa24dc7c9d844e9089d300b26a687c1b9c8360d90b0a7bfb8399e73e61e2eff943571bf53ee159fe9da2f9d78079f785585903bfa8cc69ee4d93e55b3dda3f8bd25e2d5685d874b18e5aeb2fef10228c718635eabadb936cd45911451b364418c6bca34c6680d283c9b0e637c26e6257e1e7f4ec19ed78f0e6da1c3f6e3f10c1b0658d789';

/** Runs `run` with `crypto.getRandomValues` filling fixed bytes. */
async function withFixedRandom<T>(run: () => Promise<T>): Promise<T> {
  const original = crypto.getRandomValues;
  crypto.getRandomValues = ((array: Uint8Array) => {
    FIXED_BYTES.forEach((b, i) => {
      array[i] = b;
    });
    return array;
  }) as typeof crypto.getRandomValues;
  try {
    return await run();
  } finally {
    crypto.getRandomValues = original;
  }
}

test('encoding the starter tank with fixed random bytes gives the stored code', async () => {
  const code = await withFixedRandom(() => encodeTankCode(STARTER));
  expect(code).toBe(GOLDEN);
});
