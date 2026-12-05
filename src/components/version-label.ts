/** The build's label in the main menu: `v0.1.1` for a release, `v0.1.1 · abc1234` otherwise. */
export function versionLabel(version: string, commit: string, release: boolean): string {
  const name = `v${version}`;
  const short = commit.trim().slice(0, 7);
  return release || !short ? name : `${name} · ${short}`;
}

/** Set at build time by next.config.ts. Reads must stay literal so Next inlines them. */
export function buildVersionLabel(): string {
  return versionLabel(
    process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0',
    process.env.NEXT_PUBLIC_BUILD_COMMIT ?? '',
    process.env.NEXT_PUBLIC_BUILD_RELEASE === '1',
  );
}
