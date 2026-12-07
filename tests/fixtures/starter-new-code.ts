import { canonicalBuild, marksOfDesign } from '../../src/game/core/tank-build';
import { encodeBuildCode } from '../../src/game/core/tank-code-v2';
import { STARTER as BUILT_IN_STARTER } from '../../src/game/data/catalog';

/**
 * The starter tank holding the new code, the form a stored profile has after its upgrade. The
 * profile tests use it so that a stored tank comes back from a load as it was stored; the upgrade
 * of an old code has its own test (`profile-upgrade.test.ts`).
 */
export const STARTER = {
  ...BUILT_IN_STARTER,
  sourceCode: encodeBuildCode(canonicalBuild(BUILT_IN_STARTER.parts, marksOfDesign(true))),
};
