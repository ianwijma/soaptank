import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { ESLint } from 'eslint';

// The real config, run on small in-memory snippets, so the lint rules cannot silently stop working.
const root = resolve(import.meta.dir, '..');
const eslint = new ESLint({ cwd: root, overrideConfigFile: resolve(root, 'eslint.config.mjs') });

async function lint(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: resolve(root, file) });
  return result.messages.map((m) => `${m.ruleId ?? 'parse'}: ${m.message}`);
}

const bites = async (file: string, code: string, rule = 'no-restricted-imports') => {
  const messages = await lint(file, code);
  expect(messages.length).toBeGreaterThan(0);
  expect(messages.every((m) => m.startsWith(`${rule}:`))).toBe(true);
};
const passes = async (file: string, code: string) => expect(await lint(file, code)).toEqual([]);

// [folder, a file in it, forbidden relative path, forbidden alias path, forbidden package]
const rows: [string, string, string, string, string | undefined, string | undefined][] = [
  [
    'simulation',
    'src/game/simulation/x.ts',
    '../render/x',
    '@/game/render/x',
    'pixi.js',
    '../data/catalog',
  ],
  ['core', 'src/game/core/art/x.ts', '../../services/x', '@/game/services/x', 'react', './y'],
  [
    'data',
    'src/game/data/x.ts',
    '../simulation/world',
    '@/game/simulation/world',
    'next/image',
    '../core/types',
  ],
  [
    'render',
    'src/game/render/x.ts',
    '../services/x',
    '@/game/services/x',
    'react-dom',
    '../core/types',
  ],
  [
    'assets',
    'src/game/assets/x.ts',
    '../services/x',
    '@/game/services/x',
    'pixi.js',
    '../render/sharpness',
  ],
  [
    'services',
    'src/game/services/x.ts',
    '../render/x',
    '@/game/render/x',
    'react/jsx-runtime',
    '../core/types',
  ],
  ['components', 'src/components/x.tsx', '../app/x', '@/app/x', undefined, '@/game/render/x'],
];

for (const [name, file, relative, alias, pkg, allowed] of rows) {
  test(`${name}: a wrong import fails, an allowed one does not`, async () => {
    await bites(file, `import { a } from '${relative}';\nexport const b = a;\n`);
    await bites(file, `import { a } from '${alias}';\nexport const b = a;\n`);
    await bites(file, `export { a } from '${alias}';\n`);
    await bites(file, `export const b = import('${alias}');\n`, 'no-restricted-syntax');
    await bites(file, `export const b = import('${relative}');\n`, 'no-restricted-syntax');
    if (pkg) {
      await bites(file, `import x from '${pkg}';\nexport const b = x;\n`);
      await bites(file, `export const b = import('${pkg}');\n`, 'no-restricted-syntax');
    }
    if (allowed) await passes(file, `import { a } from '${allowed}';\nexport const b = a;\n`);
  });
}

test('names that only contain a layer word do not misfire', async () => {
  await passes(
    'src/game/simulation/x.ts',
    `import { a } from './render-something';\nexport const b = a;\n`,
  );
  await passes(
    'src/game/simulation/x.ts',
    `import { a } from '../core/art/art-clip';\nexport const b = a;\n`,
  );
  await passes(
    'src/game/simulation/x.ts',
    `import { a } from '../core/services-like';\nexport const b = a;\n`,
  );
  await passes(
    'src/game/core/x.ts',
    `import { a } from '../core/rendering-notes';\nexport const b = a;\n`,
  );
  await passes(
    'src/game/simulation/x.ts',
    `import { a } from 'reactive-thing';\nexport const b = a;\n`,
  );
  await passes('src/game/simulation/x.ts', `import { a } from 'next-tick';\nexport const b = a;\n`);
  await passes(
    'src/components/x.tsx',
    `import { a } from './services-panel';\nexport const b = a;\n`,
  );
  await passes(
    'src/components/x.tsx',
    `import { a } from '@/game/services/x';\nexport const b = a;\n`,
  );
  await passes('src/components/x.tsx', `import { a } from '@/app-like/x';\nexport const b = a;\n`);
});

test('components may use pixi.js, also as a dynamic import', async () => {
  await passes('src/components/x.tsx', `export const p = import('pixi.js');\n`);
});

test('the rules and data do not touch the DOM or storage', async () => {
  for (const file of ['src/game/simulation/x.ts', 'src/game/core/x.ts', 'src/game/data/x.ts']) {
    for (const name of ['window', 'document', 'localStorage', 'sessionStorage', 'navigator']) {
      await bites(file, `export const b = ${name};\n`, 'no-restricted-globals');
    }
  }
  await passes('src/game/services/x.ts', `export const b = window;\n`);
});

test('an unused disable comment fails', async () => {
  const messages = await lint(
    'src/game/simulation/x.ts',
    `// eslint-disable-next-line no-restricted-imports -- nothing to excuse\nexport const b = 1;\n`,
  );
  expect(messages.length).toBe(1);
  expect(messages[0]).toContain('Unused eslint-disable directive');
});

test('a disable comment with a reason excuses one import', async () => {
  await passes(
    'src/game/services/x.ts',
    `// eslint-disable-next-line no-restricted-imports -- known exception\nimport { a } from '../render/x';\nexport const b = a;\n`,
  );
});
