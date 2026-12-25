import type { Page } from '@playwright/test';

/**
 * For fixtures that mount the production viewport, which decides the look itself: call before
 * `goto`, and expect a count above 0 once the picture is up. Only photoreal fetches these files.
 */
export function photorealFiles(page: Page) {
  const fetched: string[] = [];
  page.on('requestfinished', (request) => {
    if (new URL(request.url()).pathname.startsWith('/photoreal/')) fetched.push(request.url());
  });
  return () => fetched.length;
}
