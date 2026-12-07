import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import { LEGACY_CREATOR_SPECS, LEGACY_CREATOR_STATE } from './e2e/legacy-creator';

const legacy = LEGACY_CREATOR_SPECS.map((name) => `**/${name}`);
export default defineConfig({
  testDir: './e2e',
  // The new editor is the editor everywhere. The specs that still run against the old creator
  // (`e2e/legacy-creator.ts`, until row E22 retires them) run with its cookie.
  projects: [
    { name: 'editor', testIgnore: legacy },
    { name: 'old-creator', testMatch: legacy, use: { storageState: LEGACY_CREATOR_STATE } },
  ],
  outputDir: './test-results/playwright',
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: 'http://localhost:3101',
    viewport: { width: 1200, height: 1000 },
    headless: true,
    // The built game registers a service worker. It stays off, so that specs can hold back or
    // change what a page loads; `e2e/offline.spec.ts` switches it on.
    serviceWorkers: 'block',
    launchOptions: {
      executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'bun run start --port 3101',
      url: 'http://localhost:3101',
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
