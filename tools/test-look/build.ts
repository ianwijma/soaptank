/** The build folder of the test build. The Dockerfile copies `.next` only, never this one. */
export const TEST_LOOK_DIR = '.next-test';

/**
 * Whether `next.config.ts` makes the test build (`tools/test-look/index.ts`). Throws when the flag
 * comes together with a build that reaches players: a release, a preview image or Vercel.
 */
export function wantsTestLook(env: Record<string, string | undefined>): boolean {
  if (env.SOAPTANK_TEST_LOOK !== '1') return false;
  for (const name of ['BUILD_RELEASE', 'BUILD_PREVIEW_PR', 'BUILD_COMMIT', 'VERCEL'])
    if (env[name])
      throw new Error(`SOAPTANK_TEST_LOOK is for the browser tests only, but ${name} is set too.`);
  return true;
}
