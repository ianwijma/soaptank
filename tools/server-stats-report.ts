import { statReport } from './fixtures/server-stats';

// Prints the stat report as this runtime (Bun, JavaScriptCore) calculates it, for the browser spec
// (`e2e/server-stats.spec.ts`) to compare with Chrome's. The game's rules cannot be loaded in
// Node, which is what Playwright runs in, so Bun makes the report and prints it.
console.log(JSON.stringify(statReport()));
