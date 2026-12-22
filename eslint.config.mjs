// Module boundaries between the layers in docs/architecture.md ("Three layers").
// Only import rules live here: no style rules, no presets, no fixes.
// The custom rule resolves every import to a path and reads the table below:
// each row says which folders it covers and what they must not import.
import tsParser from '@typescript-eslint/parser';
import layerImports from './tools/lint/layer-imports-rule.mjs';

const RULE_FOLDERS = ['src/game/simulation', 'src/game/core', 'src/game/data'];
const RENDER_FOLDERS = ['src/game/render', 'src/game/assets'];
const SERVICE_FOLDERS = ['src/game/services', 'src/components', 'src/app'];

export const layerRows = [
  // The rules and the data they read: nothing from rendering or browser services, no Pixi, React or Next.
  {
    from: RULE_FOLDERS,
    forbidFolders: [...RENDER_FOLDERS, ...SERVICE_FOLDERS],
    forbidPackages: ['pixi.js', 'react', 'react-dom', 'next'],
  },
  // Rendering: nothing from browser services, no React or Next.
  {
    from: RENDER_FOLDERS,
    forbidFolders: SERVICE_FOLDERS,
    forbidPackages: ['react', 'react-dom', 'next'],
  },
  // Browser services (and the app shell on top): no import rule, the components host the renderer.
];

export default [
  {
    ignores: ['.next/**', '.next-test/**', 'node_modules/**', 'out/**', 'build/**', 'coverage/**'],
  },
  {
    // JavaScript files too: the project allows them (`allowJs`), though it has none today.
    files: ['src/**/*.{ts,tsx,js,jsx,mjs,cjs}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaFeatures: { jsx: true } },
      sourceType: 'module',
    },
    plugins: { layers: layerImports },
    rules: { 'layers/layer-imports': ['error', { rows: layerRows }] },
    // A stale `eslint-disable` comment fails too, so an exception cannot outlive its import.
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },

  // Simulation, core and data do not touch the DOM, browser storage, audio or frame callbacks.
  {
    files: [
      'src/game/simulation/**/*.{ts,tsx,js,jsx,mjs,cjs}',
      'src/game/core/**/*.{ts,tsx,js,jsx,mjs,cjs}',
      'src/game/data/**/*.{ts,tsx,js,jsx,mjs,cjs}',
    ],
    rules: {
      'no-restricted-globals': [
        'error',
        ...[
          'window',
          'document',
          'localStorage',
          'sessionStorage',
          'navigator',
          'indexedDB',
          'AudioContext',
          'Audio',
          'requestAnimationFrame',
        ].map((name) => ({
          name,
          message: 'The rules must not touch the DOM or browser storage (docs/architecture.md)',
        })),
      ],
    },
  },
];
