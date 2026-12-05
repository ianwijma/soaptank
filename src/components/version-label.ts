/** The build's label in the main menu: `v0.1.1` for a release, `v0.1.1 · abc1234` otherwise. */
export function versionLabel(version: string, commit: string, release: boolean): string {
  const name = `v${version}`;
  const short = commit.trim().slice(0, 7);
  return release || !short ? name : `${name} · ${short}`;
}

/**
 * Set at build time by next.config.ts. Each read must stay a literal `process.env.NAME` so Next
 * inlines it. Bundlers that define nothing (the Bun browser fixtures) leave `process` undefined,
 * so a failed read falls back to no value.
 */
function read(get: () => string | undefined): string | undefined {
  try {
    return get();
  } catch {
    return undefined;
  }
}

export function buildVersionLabel(): string {
  return versionLabel(
    read(() => process.env.NEXT_PUBLIC_APP_VERSION) ?? '0.0.0',
    read(() => process.env.NEXT_PUBLIC_BUILD_COMMIT) ?? '',
    read(() => process.env.NEXT_PUBLIC_BUILD_RELEASE) === '1',
  );
}
