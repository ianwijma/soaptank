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

const bites = async (file: string, code: string, rule = 'layers/layer-imports') => {
  const messages = await lint(file, code);
  expect(messages.length).toBeGreaterThan(0);
  expect(messages.every((m) => m.startsWith(`${rule}:`))).toBe(true);
  return messages;
};
const passes = async (file: string, code: string) => expect(await lint(file, code)).toEqual([]);

const ruleFiles = ['src/game/simulation/x.ts', 'src/game/core/art/x.ts', 'src/game/data/x.ts'];
const renderFiles = ['src/game/render/x.ts', 'src/game/assets/x.ts'];

// Every way an import can be written, for a forbidden specifier.
async function allFormsBite(file: string, specifier: string) {
  await bites(file, `import { a } from '${specifier}';\nexport const b = a;\n`);
  await bites(file, `import type { A } from '${specifier}';\nexport type B = A;\n`);
  await bites(file, `import '${specifier}';\n`);
  await bites(file, `export { a } from '${specifier}';\n`);
  await bites(file, `export * from '${specifier}';\n`);
  await bites(file, `export const b = import('${specifier}');\n`);
  await bites(file, `export const b = import(\`${specifier}\`);\n`);
  await bites(file, `const r = require('${specifier}');\nexport const b = r;\n`);
  await bites(file, `export type T = typeof import('${specifier}');\n`);
  await bites(file, `export type T = import('${specifier}').A;\n`);
}

test('rules and data: rendering, services, UI and their packages are forbidden', async () => {
  for (const file of ruleFiles) {
    const up = file.includes('/art/') ? '../../' : '../';
    for (const folder of ['render', 'assets', 'services']) {
      await allFormsBite(file, `${up}${folder}/x`);
      await allFormsBite(file, `@/game/${folder}/x`);
    }
    for (const folder of ['components', 'app']) {
      await allFormsBite(file, `@/${folder}/x`);
      await allFormsBite(file, `${up}../${folder}/x`);
    }
    for (const pkg of ['pixi.js', 'react', 'react-dom', 'next']) {
      await bites(file, `import x from '${pkg}';\nexport const b = x;\n`);
      await bites(file, `export const b = import('${pkg}');\n`);
      await bites(file, `const r = require('${pkg}');\nexport const b = r;\n`);
    }
    await bites(file, `import { jsx } from 'react/jsx-runtime';\nexport const b = jsx;\n`);
    await bites(
      file,
      `import { useRouter } from 'next/navigation';\nexport const b = useRouter;\n`,
    );
    await bites(file, `import { Sprite } from 'pixi.js/sprite';\nexport const b = Sprite;\n`);
  }
});

test('rules and data: same layer, core, data and other packages stay clean', async () => {
  for (const file of ruleFiles) {
    const up = file.includes('/art/') ? '../../' : '../';
    await passes(file, `import { a } from './y';\nexport const b = a;\n`);
    await passes(file, `import { a } from '${up}core/types';\nexport const b = a;\n`);
    await passes(file, `import { a } from '${up}data/catalog';\nexport const b = a;\n`);
    await passes(file, `import { a } from '@/game/core/types';\nexport const b = a;\n`);
  }
  await passes(
    'src/game/data/x.ts',
    `import { a } from '../simulation/world';\nexport const b = a;\n`,
  );
  await passes(
    'src/game/simulation/x.ts',
    `import { a } from 'reactive-thing';\nexport const b = a;\n`,
  );
  await passes('src/game/simulation/x.ts', `import { a } from 'next-tick';\nexport const b = a;\n`);
});

test('rendering and assets: services, UI, React and Next are forbidden', async () => {
  for (const file of renderFiles) {
    await allFormsBite(file, '../services/x');
    await allFormsBite(file, '@/game/services/x');
    await allFormsBite(file, '../../components/x');
    await allFormsBite(file, '@/components/x');
    await allFormsBite(file, '../../app/x');
    await allFormsBite(file, '@/app/x');
    for (const pkg of ['react', 'react-dom', 'next']) {
      await bites(file, `import x from '${pkg}';\nexport const b = x;\n`);
      await bites(file, `export const b = import('${pkg}');\n`);
    }
    await bites(file, `import { jsx } from 'react/jsx-runtime';\nexport const b = jsx;\n`);
    await bites(
      file,
      `import { useRouter } from 'next/navigation';\nexport const b = useRouter;\n`,
    );
  }
});

test('rendering and assets: allowed imports stay clean', async () => {
  const ok = [
    '../core/types',
    '../simulation/world',
    '../data/catalog',
    '../render/x',
    '../assets/x',
    '@/game/simulation/world',
    'pixi.js',
    'pixi.js/sprite',
  ];
  for (const file of renderFiles) {
    for (const specifier of ok) {
      await passes(file, `import { a } from '${specifier}';\nexport const b = a;\n`);
    }
  }
});

test('browser services, components and app have no import rule', async () => {
  const everything = [
    '../render/x',
    '@/game/assets/x',
    '@/game/simulation/world',
    '@/game/services/x',
    '@/components/x',
    '@/app/x',
    'react',
    'react/jsx-runtime',
    'next/navigation',
    'pixi.js',
  ];
  for (const file of ['src/game/services/x.ts', 'src/components/x.tsx', 'src/app/x.tsx']) {
    for (const specifier of everything) {
      await passes(file, `import { a } from '${specifier}';\nexport const b = a;\n`);
    }
  }
  await passes('src/components/x.tsx', `export const p = import('pixi.js');\n`);
});

test('the review probes: the path decides, not the text', async () => {
  // A roundabout spelling of a forbidden import fails.
  await bites('src/game/simulation/x.ts', `import './../render/drawn-shake';\n`);
  await bites(
    'src/game/simulation/x.ts',
    `import { a } from '../core/../render/x';\nexport const b = a;\n`,
  );
  // A roundabout spelling of an allowed import passes.
  await passes(
    'src/game/render/x.ts',
    `import type { Vec } from '../services/../core/types';\nexport type V = Vec;\n`,
  );
  await bites(
    'src/game/simulation/x.ts',
    `const r = require('../render/x');\nexport const b = r;\n`,
  );
  await bites('src/game/simulation/x.ts', 'export const b = import(`../render/x`);\n');
  await bites('src/game/simulation/x.ts', `export type T = typeof import('../render/x');\n`);
  // From the re-check: a doubled slash after the alias, import-equals, a computed path, a .js file.
  await bites('src/game/simulation/x.ts', `import '@//game/render/drawn-shake';\n`);
  await bites(
    'src/game/render/x.ts',
    `import type R = require('../services/stage-runtime');\nexport type T = R;\n`,
  );
  await bites(
    'src/game/render/x.ts',
    `const id = '../services/stage-runtime';\nexport const b = import(id);\n`,
  );
  await bites('src/game/simulation/x.js', `import '../render/drawn-shake';\n`);
  // A computed path is fine where no import rule applies.
  await passes('src/components/x.ts', `const id = './y';\nexport const b = import(id);\n`);
});

test('the message names both layers and points to the document', async () => {
  const [message] = await bites('src/game/simulation/x.ts', `import '../render/x';\n`);
  expect(message).toContain('src/game/simulation');
  expect(message).toContain('src/game/render');
  expect(message).toContain('docs/architecture.md');
});

test('names that only contain a layer word do not misfire', async () => {
  await passes(
    'src/game/core/x.ts',
    `import { a } from './render-helpers';\nexport const b = a;\n`,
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
    'src/components/services-panel.tsx',
    `import { a } from './services-panel-parts';\nexport const b = a;\n`,
  );
  await passes(
    'src/game/core/x.ts',
    `import { a } from './services-panel';\nexport const b = a;\n`,
  );
  await passes('src/game/render/x.ts', `import { a } from './app-like/x';\nexport const b = a;\n`);
  await passes('src/game/core/x.ts', `import { a } from '@/app-like/x';\nexport const b = a;\n`);
});

test('the rules and data do not touch the DOM, storage, audio or frame callbacks', async () => {
  const names = [
    'window',
    'document',
    'localStorage',
    'sessionStorage',
    'navigator',
    'indexedDB',
    'AudioContext',
    'Audio',
    'requestAnimationFrame',
  ];
  for (const file of ['src/game/simulation/x.ts', 'src/game/core/x.ts', 'src/game/data/x.ts']) {
    for (const name of names) {
      await bites(file, `export const b = ${name};\n`, 'no-restricted-globals');
    }
  }
  await passes('src/game/services/x.ts', `export const b = window;\n`);
});

test('an unused disable comment fails', async () => {
  const messages = await lint(
    'src/game/simulation/x.ts',
    `// eslint-disable-next-line layers/layer-imports -- nothing to excuse\nexport const b = 1;\n`,
  );
  expect(messages.length).toBe(1);
  expect(messages[0]).toContain('Unused eslint-disable directive');
});

test('a disable comment with a reason excuses one import', async () => {
  await passes(
    'src/game/simulation/x.ts',
    `// eslint-disable-next-line layers/layer-imports -- known exception\nimport { a } from '../render/x';\nexport const b = a;\n`,
  );
});
