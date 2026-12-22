import { expect, test } from '@playwright/test';
import { TEST_LOOK_MARKER } from '../tools/test-look';

// The control of `shipped/test-look-absent.spec.ts`: this group does run on the test build, so the
// marker that must be missing from a shipped build is a real one.
test('the browser tests run on the test build: Play shows with no photoreal file loaded', async ({
  page,
}) => {
  const files: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/photoreal/')) files.push(pathname);
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { __soaptankTestLook?: string }).__soaptankTestLook,
    ),
  ).toBe(TEST_LOOK_MARKER);
  expect(files).toEqual([]);
});
