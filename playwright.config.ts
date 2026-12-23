import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

/*
 * Two groups (docs/photoreal-only-spec.md, section 7), each on its own build, port and command:
 * - `rules`, the default (`bun run test:e2e`): every spec but the ones below, on the test build
 *   (`.next-test`), whose start screen loads nothing up front.
 * - `shipped` (`bun run test:e2e:shipped`): the build players get, with the whole real loading. The
 *   two long files of the "Bot playthrough" job run with it.
 */
const shipped = process.env.SOAPTANK_E2E === 'shipped';
const port = shipped ? 3103 : 3101;
const SHIPPED_ONLY = ['shipped/**/*.spec.ts', 'playthrough.spec.ts', 'recorded-run.spec.ts'];

export default defineConfig({
  testDir: './e2e',
  // The new editor is the editor everywhere: one project runs every spec.
  projects: shipped
    ? [
        { name: 'shipped', testMatch: SHIPPED_ONLY },
        // One real update too: the worker's shared cache of files is full by then.
        {
          name: 'shipped-update',
          testMatch: 'update-notice.spec.ts',
          grep: /Update now in the dialog takes the new version/,
        },
      ]
    : [{ name: 'editor', testIgnore: SHIPPED_ONLY }],
  outputDir: './test-results/playwright',
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1200, height: 1000 },
    headless: true,
    // The built game registers a service worker. It stays off, so that specs can hold back or
    // change what a page loads; `e2e/shipped/offline.spec.ts` switches it on.
    serviceWorkers: 'block',
    launchOptions: {
      executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `bun run start --port ${port}`,
      url: `http://localhost:${port}`,
      env: { SOAPTANK_TEST_LOOK: shipped ? '' : '1' },
      reuseExistingServer: true,
      timeout: 120000,
    },
    {
      command: 'bun tools/visual-fixtures.ts',
      url: 'http://127.0.0.1:3102',
      reuseExistingServer: true,
      timeout: 120000,
    },
  ],
});
