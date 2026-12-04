/**
 * Register the worker that lets the built game load without a network (`src/app/sw.js`). Not
 * under `next dev`. The game does not depend on it: where it cannot be registered, it loads from
 * the network as before.
 */
export function registerServiceWorker() {
  if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
  // `updateViaCache: 'none'`: a new build is never hidden by a cached copy of the worker.
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
}
