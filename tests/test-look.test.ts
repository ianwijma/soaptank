import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TEST_LOOK_DIR, wantsTestLook } from '../tools/test-look/build';

// The test build's start must stay out of players' reach (decision 288).
const root = join(import.meta.dir, '..');

test('only the flag asks for the test build', () => {
  expect(wantsTestLook({})).toBe(false);
  expect(wantsTestLook({ SOAPTANK_TEST_LOOK: '' })).toBe(false);
  expect(wantsTestLook({ SOAPTANK_TEST_LOOK: '0' })).toBe(false);
  expect(wantsTestLook({ BUILD_RELEASE: '1' })).toBe(false);
  expect(wantsTestLook({ SOAPTANK_TEST_LOOK: '1' })).toBe(true);
  // The image build passes these empty when they are not set.
  expect(wantsTestLook({ SOAPTANK_TEST_LOOK: '1', BUILD_RELEASE: '' })).toBe(true);
});

/** What `next.config.ts` itself gives with these settings. */
function config(env: Record<string, string>): { distDir?: string; swaps: boolean } {
  const { SOAPTANK_TEST_LOOK, BUILD_RELEASE, BUILD_PREVIEW_PR, BUILD_COMMIT, VERCEL, ...rest } =
    process.env;
  const script =
    "const { default: c } = await import('./next.config.ts');" +
    "console.log(JSON.stringify({ distDir: c.distDir, swaps: 'webpack' in c }));";
  const text = execFileSync(process.execPath, ['-e', script], {
    cwd: root,
    env: { ...rest, ...env } as NodeJS.ProcessEnv,
    encoding: 'utf8',
    stdio: 'pipe',
  });
  return JSON.parse(text);
}

test('a normal build swaps nothing; the test build goes to its own folder', () => {
  expect(config({})).toEqual({ swaps: false });
  expect(config({ BUILD_RELEASE: '1' })).toEqual({ swaps: false });
  expect(config({ SOAPTANK_TEST_LOOK: '1' })).toEqual({ distDir: TEST_LOOK_DIR, swaps: true });
});

test('a release, a preview image, any image and Vercel refuse the flag', () => {
  for (const name of ['BUILD_RELEASE', 'BUILD_PREVIEW_PR', 'BUILD_COMMIT', 'VERCEL'])
    expect(() => config({ SOAPTANK_TEST_LOOK: '1', [name]: '1' }), name).toThrow(
      'for the browser tests only',
    );
});

/** Whether code imports anything of `tools/test-look`; comments may name it. */
const importsTestLook = (text: string) =>
  // A quoted path, or a template literal that is the argument of an `import()`.
  /(['"])[^'"\s]*tools\/test-look(?:\/[^'"\s]*)?\1/.test(text) ||
  /import\s*\((?:\s|\/\*[\s\S]*?\*\/)*`[^`]*tools\/test-look[/`]/.test(text);

test('every way to import a file of the test look is found', () => {
  for (const path of ['', '/', '/index', '/index.ts', '/renderer', '/marker', '/build.ts']) {
    const full = `../../../tools/test-look${path}`;
    for (const text of [
      `import { x } from '${full}';`,
      `import "${full}";`,
      `export * from '${full}';`,
      `const x = await import('${full}');`,
      `const x = await import(/* webpackChunkName: "x" */ \`${full}\`);`,
      `const x = require('${full}');`,
    ])
      expect(importsTestLook(text), text).toBe(true);
  }
  expect(importsTestLook('// see `tools/test-look/index.ts`')).toBe(false);
  expect(importsTestLook("import x from '../tools/test-lookup';")).toBe(false);
});

test('the image takes the normal build, and no shipped code names the test look', () => {
  expect(readFileSync(join(root, 'Dockerfile'), 'utf8')).not.toMatch(/next-test|TEST_LOOK/);
  const naming: string[] = [];
  for (const name of readdirSync(join(root, 'src'), { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(name)) continue;
    const text = readFileSync(join(root, 'src', name), 'utf8');
    if (importsTestLook(text)) naming.push(name);
    // The swap looks for this one name, so another way to the module would miss it.
    const wrong = [...text.matchAll(/from '([^']*render\/look[^']*|\.\.?\/look[^']*)'/g)];
    expect(wrong.map((match) => match[1]).filter((path) => path !== '@/game/render/look')).toEqual(
      [],
    );
  }
  expect(naming).toEqual([]);
});
