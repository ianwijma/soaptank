export interface BuildInfo {
  version: string;
  commit?: string;
  /** ISO 8601, UTC. */
  buildTime?: string;
  release: boolean;
  /** The pull request number of a preview build; undefined for production. */
  previewPr?: number;
}

/** A build value that is empty or missing means "not known": undefined. */
export function buildValue(raw: string | undefined): string | undefined {
  const value = raw?.trim();
  return value ? value : undefined;
}

/**
 * A preview's pull request number: a positive safe integer, else undefined. A number too large to
 * be exact (it would round to another number, or overflow to Infinity) counts as not given.
 */
export function parsePreviewPr(raw: string | undefined): number | undefined {
  const value = buildValue(raw);
  if (!value || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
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

/** The build values a feedback report carries (docs/feedback-plan.md, section 5, "Build"). */
export function buildInfo(): BuildInfo {
  return {
    version: read(() => process.env.NEXT_PUBLIC_APP_VERSION) ?? '0.0.0',
    commit: buildValue(read(() => process.env.NEXT_PUBLIC_BUILD_COMMIT)),
    buildTime: buildValue(read(() => process.env.NEXT_PUBLIC_BUILD_TIME)),
    release: read(() => process.env.NEXT_PUBLIC_BUILD_RELEASE) === '1',
    previewPr: parsePreviewPr(read(() => process.env.NEXT_PUBLIC_BUILD_PREVIEW_PR)),
  };
}
