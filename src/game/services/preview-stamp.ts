import { buildInfo } from '../../components/build-info';

/** When a run save or profile was last written in a preview build (ms since the epoch). */
export const PREVIEW_STAMP_KEY = 'soaptank.preview.lastWrite';

export const isPreviewBuild = () => buildInfo().previewPr !== undefined;

function browserStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Notes that a save was written, in a preview build only (production: does nothing). Never throws.
 * Kept apart from the stores so that they can call it without a cycle.
 */
export function stampPreviewWrite(
  preview: boolean = isPreviewBuild(),
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = preview ? browserStorage() : null,
  now: number = Date.now(),
): void {
  if (!preview) return;
  try {
    storage?.setItem(PREVIEW_STAMP_KEY, String(now));
  } catch {
    // A refused write only means the stamp is older than it should be.
  }
}
