import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StatReportRow } from '../tools/fixtures/server-stats';

// The repository root comes from this file's own place, not from where Playwright was started.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// The backend runs the game's own validation and `tankStats` under Bun (JavaScriptCore); the
// browser runs the same code in Chrome (V8). The rules use their own exact math so both give the
// same bits (plan, section 5: the browser and the server return identical stats for the same
// build). Bun makes the server's report and prints it; the page makes the browser's.
const bun: StatReportRow[] = JSON.parse(
  execFileSync('bun', [join(root, 'tools', 'server-stats-report.ts')], {
    encoding: 'utf8',
    cwd: root,
    maxBuffer: 64 * 1024 * 1024,
  }),
);

test('the browser and the server calculate identical stats for every example build', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102');
  await page.getByLabel('Fixture').selectOption('server-stats');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Ready', { timeout: 120000 });
  const chrome: StatReportRow[] = JSON.parse((await status.getAttribute('data-server-stats'))!);

  // The examples are not an empty list, and include the 75 built-in tanks and the abusive builds.
  expect(bun.length).toBeGreaterThan(75);
  // The server's check says yes to most of them and no to some: if every verdict were a refusal in
  // both engines, the stats comparison below would have nothing to compare.
  const accepted = (rows: StatReportRow[]) => rows.filter((row) => !('error' in row.server)).length;
  expect(accepted(bun)).toBeGreaterThan(70);
  expect(accepted(bun)).toBeLessThan(bun.length);
  expect(accepted(chrome)).toBe(accepted(bun));
  expect(chrome.map((row) => row.code)).toEqual(bun.map((row) => row.code));
  for (const [at, row] of bun.entries()) {
    // Same code, same stats from the editor's path, same verdict and numbers from the server's check.
    expect(chrome[at].browser, row.label).toEqual(row.browser);
    expect(chrome[at].server, row.label).toEqual(row.server);
  }
  // And in each engine the server's stats are the browser path's stats.
  for (const row of [...bun, ...chrome])
    if (!('error' in row.server)) expect(row.server.stats, row.label).toEqual(row.browser);
  expect(errors).toEqual([]);
});
