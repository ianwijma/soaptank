// Module boundaries between the layers in docs/architecture.md ("Three layers").
// Only import rules live here: no style rules, no presets, no fixes.
// A layer is a folder. Each block at the bottom is one row of that table:
// the folders it covers, and what they must not import.
import tsParser from '@typescript-eslint/parser';

// A game layer folder (`src/game/<name>`), written with the `@/` alias
// (`@/game/render/x`) or relatively (`../render/x`, `../../render/x`,
// `../game/render/x`). The folder name must be a whole path segment, so
// `render-menu` or `core/art` never match. A file in its own folder writes
// `./x`, which is never matched.
const gameFolders = (...names) => {
  const any = names.join('|');
  return `@/game/(${any})(/|$)|(\\.\\./)+(game/)?(${any})(/|$)`;
};
// A folder directly in `src` (`components`, `app`).
const topFolders = (...names) => {
  const any = names.join('|');
  return `@/(${any})(/|$)|(\\.\\./)+(${any})(/|$)`;
};
// Packages, with their sub-paths (`react/jsx-runtime`).
const packages = (...names) => `(${names.join('|').replaceAll('.', '\\.')})(/|$)`;

// One block per layer. `no-restricted-imports` covers `import` and `export ... from`
// (types too); `no-restricted-syntax` covers the dynamic `import('...')` it does not see.
const layer = (files, { forbids, why }) => {
  const regexes = forbids.map((source) => new RegExp(`^(${source})`).source);
  return {
    files,
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: regexes.map((regex) => ({ regex, message: `${why} (docs/architecture.md)` })) },
      ],
      'no-restricted-syntax': [
        'error',
        ...regexes.map((regex) => ({
          selector: `ImportExpression > Literal.source[value=/${regex}/]`,
          message: `${why}; a dynamic import() counts like an import (docs/architecture.md)`,
        })),
      ],
    },
  };
};

const NO_UI = topFolders('components', 'app');
const NO_UI_PACKAGES = packages('react', 'react-dom', 'next');
const NO_PIXI = packages('pixi.js');

export default [
  { ignores: ['.next/**', 'node_modules/**', 'out/**', 'build/**', 'coverage/**'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaFeatures: { jsx: true } },
      sourceType: 'module',
    },
    // A stale `eslint-disable` comment fails too, so an exception cannot outlive its import.
    linterOptions: { reportUnusedDisableDirectives: 'error' },
  },

  // Simulation and core: the rules. No drawing, no assets, no browser services, no UI.
  layer(['src/game/simulation/**/*.{ts,tsx}', 'src/game/core/**/*.{ts,tsx}'], {
    forbids: [gameFolders('render', 'assets', 'services'), NO_UI, NO_PIXI, NO_UI_PACKAGES],
    why: 'The rules (simulation, core) must not import rendering, assets, services, UI, Pixi or React',
  }),

  // Data: the hand-kept JSON and its readers. Below the rules, so it imports none of them.
  layer(['src/game/data/**/*.{ts,tsx}'], {
    forbids: [
      gameFolders('render', 'assets', 'services', 'simulation'),
      NO_UI,
      NO_PIXI,
      NO_UI_PACKAGES,
    ],
    why: 'Game data must not import the rules, rendering, assets, services, UI, Pixi or React',
  }),

  // Simulation, core and data do not touch the DOM or browser storage.
  {
    files: [
      'src/game/simulation/**/*.{ts,tsx}',
      'src/game/core/**/*.{ts,tsx}',
      'src/game/data/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'localStorage', 'sessionStorage', 'navigator'].map((name) => ({
          name,
          message: 'The rules must not touch the DOM or browser storage (docs/architecture.md)',
        })),
      ],
    },
  },

  // Render: draws the rules' state. No browser services, no UI.
  layer(['src/game/render/**/*.{ts,tsx}'], {
    forbids: [gameFolders('services'), NO_UI, NO_UI_PACKAGES],
    why: 'Rendering must not import browser services, UI or React',
  }),

  // Assets: loading and caching artwork. No Pixi, no browser services, no UI.
  layer(['src/game/assets/**/*.{ts,tsx}'], {
    forbids: [gameFolders('services'), NO_UI, NO_PIXI, NO_UI_PACKAGES],
    why: 'Assets must not import browser services, UI, Pixi or React',
  }),

  // Services: browser services (storage, audio, input). No drawing, no UI.
  layer(['src/game/services/**/*.{ts,tsx}'], {
    forbids: [gameFolders('render'), NO_UI, NO_PIXI, NO_UI_PACKAGES],
    why: 'Browser services must not import rendering, UI, Pixi or React',
  }),

  // Components: screens may use every game layer, but not the app routes above them.
  layer(['src/components/**/*.{ts,tsx}'], {
    forbids: [topFolders('app')],
    why: 'Components must not import the app routes',
  }),
];
