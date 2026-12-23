import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { reloadGame, watchForPageErrors } from '../helpers/journey/app';
import { continueSavedRun } from '../helpers/journey/play';
import { enterRunFromLanding } from '../helpers/photoreal';

const list = JSON.parse(readFileSync('src/game/render/photoreal/files.json', 'utf8')) as {
  files: { path: string }[];
};

const photorealRequests = (page: Page) => {
  const paths: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/photoreal/')) paths.push(pathname.slice('/photoreal/'.length));
  });
  return paths;
};
const photorealOn = (page: Page) =>
  expect.poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 60000 }).toBe(true);

// What a player does the first two times, on the build a player gets (decisions 275 and 277). A
// small window: software graphics draw it 13 to 31 times a second, a large one once or twice.
test.use({ viewport: { width: 600, height: 400 } });

test('a first visit loads every file once and plays photoreal; the next visit loads none and goes on', async ({
  page,
}) => {
  test.setTimeout(180000);
  const errors = watchForPageErrors(page);
  const asked = photorealRequests(page);
  await enterRunFromLanding(page, '/');
  await photorealOn(page);
  // Every file once: the run took them from memory and asked for nothing again.
  expect([...asked].sort()).toEqual(list.files.map((file) => file.path).sort());

  asked.length = 0;
  await reloadGame(page);
  await continueSavedRun(page);
  await photorealOn(page);
  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
});
