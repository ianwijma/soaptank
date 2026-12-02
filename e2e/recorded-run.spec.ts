import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RecordedRunReport } from '../tools/fixtures/recorded-run';
import type { RecordingSummary } from '../tools/recorded-runs/summary';

// The same committed file the Bun test replays. What the replay must give is read from it, so a
// re-record never needs this spec edited. The game's rules cannot be loaded in Node, so Bun
// decodes the file (with `decodeRecording`) and prints its summary.
const name = 'bot-seed-17';
const expected: RecordingSummary = JSON.parse(
  execFileSync('bun', ['tools/recorded-runs/summary.ts', join('recordings', `${name}.run.txt`)], {
    encoding: 'utf8',
    cwd: process.cwd(),
  }),
);
// A replay takes about a minute locally, and CI machines are about twice as slow. CI gives it
// the same larger wall-clock budget as the bot playthrough; nothing it checks changes.
const replayTimeout = process.env.SOAPTANK_PLAYTHROUGH_LONG_RUN === '1' ? 600000 : 300000;

async function replayInPage(page: Page, fixture: string, timeout: number) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102');
  await page.getByLabel('Fixture').selectOption(fixture);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const status = page.getByRole('status');
  await expect(status).toContainText('Ready', { timeout });
  const report: RecordedRunReport = JSON.parse((await status.getAttribute('data-recorded-run'))!);
  return { report, errors };
}

test(`${name} replays in a real browser with every stored fingerprint`, async ({
  page,
}, testInfo) => {
  test.setTimeout(replayTimeout);
  const { report, errors } = await replayInPage(page, 'recorded-run', replayTimeout - 20000);
  const evidence = testInfo.outputPath('recorded-run-evidence.json');
  writeFileSync(evidence, JSON.stringify(report, null, 2));
  await testInfo.attach('recorded-run-evidence', {
    path: evidence,
    contentType: 'application/json',
  });
  // On a difference the message names the first differing frame.
  expect(report.ok, report.description).toBe(true);
  expect(report.name).toBe(name);
  expect(report.mismatch).toBeUndefined();
  expect(report.frames).toBe(expected.frames);
  expect(report.checkpoints).toBe(expected.checkpoints);
  expect(report.firstFingerprint).toBe(expected.firstFingerprint.value);
  expect(report.lastFingerprint).toBe(expected.lastFingerprint.value);
  expect(report.userAgent).toMatch(/Chrome\/\d+/);
  expect(report.milliseconds).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test(`${name} with one changed fingerprint is reported at that frame`, async ({ page }) => {
  // The control: a replay that cannot fail would pass the test above for nothing.
  const { report, errors } = await replayInPage(page, 'recorded-run-tampered', 120000);
  expect(report.ok).toBe(false);
  expect(report.mismatch).toMatchObject({
    frame: expected.firstFingerprint.frame,
    actual: expected.firstFingerprint.value,
    lastMatchingFrame: 0,
  });
  expect(report.mismatch!.expected).not.toBe(expected.firstFingerprint.value);
  expect(report.checkpoints).toBe(1);
  expect(report.description).toContain(`differs at frame ${expected.firstFingerprint.frame}`);
  expect(errors).toEqual([]);
});
