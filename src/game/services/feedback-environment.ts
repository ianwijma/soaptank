/**
 * The browser's part of a feedback report's `app` and `input` groups (docs/feedback-plan.md,
 * section 5): the network state, the service worker, the storage estimate and the connected
 * gamepad. Numbers and flags only; no storage key or value is read.
 */
import type { FeedbackApp, FeedbackInput } from '../core/feedback-details';

/** The state that is known at once: online or not, and whether a service worker controls the page. */
export function browserApp(): { online: boolean; serviceWorker: { controlled: boolean } } {
  return {
    online: navigator.onLine,
    serviceWorker: { controlled: !!navigator.serviceWorker?.controller },
  };
}

/** The storage estimate, which the browser answers later; undefined where it cannot say. */
export async function browserStorage(): Promise<FeedbackApp['storage']> {
  const storage = navigator.storage;
  if (!storage) return undefined;
  const [estimate, persisted] = await Promise.all([
    storage.estimate?.().catch(() => undefined),
    storage.persisted?.().catch(() => undefined),
  ]);
  return {
    usageBytes: estimate?.usage,
    quotaBytes: estimate?.quota,
    persisted,
  };
}

/** The connected gamepad's name, when one is connected (the page reads no other device). */
export function browserInput(): FeedbackInput {
  const pads = navigator.getGamepads?.() ?? [];
  const pad = [...pads].find((held) => held?.connected);
  return pad ? { gamepadName: pad.id } : {};
}
