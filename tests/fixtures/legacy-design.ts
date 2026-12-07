import type { TankDesign } from '../../src/game/core/types';
import { STARTER } from '../../src/game/data/catalog';

/**
 * A design as the old encrypted code held it: parts with a stored radius and no hit size (the old
 * format has none; a hit circle is only its radius there). For the tests of that import-only format.
 */
export const legacyDesign = (design: TankDesign): TankDesign => ({
  ...design,
  parts: design.parts.map((part) => {
    const plain = { ...part };
    delete plain.hit;
    return plain;
  }),
});

/** The old code of `OLD_STARTER`, recorded from the old encoder with fixed random bytes. */
export const OLD_STARTER_CODE =
  '1235da44040bc502b6c07b9dba3e2aa24dc7c9d844e9089d300b26a687c1b9c8360d90b0a7bfb8399e73e61e2eff943571bf53ee159fe9da2f9d78079f785585903bfa8cc69ee4d93e55b3dda3f8bd25e2d5685d874b18e5aeb2fef10228c718635eabadb936cd45911451b364418c6bca34c6680d283c9b0e637c26e6257e1e7f4ec19ed78f0e6da1c3f6e3f10c1b0658d789';

/** The starter as it was stored before the built-in tanks were read from codes: parts not rounded. */
export const OLD_STARTER: TankDesign = {
  ...STARTER,
  parts: [
    {
      key: '4_mc',
      type: 1003,
      twin: '',
      x: 0,
      y: 0,
      rotation: 0,
      scale: 0.8552631578947368,
      radius: 22.5,
    },
    {
      key: '5_mc',
      type: 2001,
      twin: '',
      x: -1,
      y: 0,
      rotation: 0,
      scale: 0.9342105263157896,
      radius: 11.825,
    },
  ],
};
