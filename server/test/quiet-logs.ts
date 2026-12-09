import { setMonitoringForTests } from '../src/monitoring';

/**
 * Preloaded by `bun run test:server` (`--preload`). Every request now writes an `info` line
 * (`src/request-log.ts`), and the backend's tests make thousands of requests: left alone, they
 * would drown the test output. Lines of level `info` and `warn` are dropped here; `error` lines
 * still reach the error output, so a failure that a test did not expect stays visible. A test that
 * looks at the log hands in its own sink (`setMonitoringForTests`), which replaces this one for
 * its length and puts it back.
 */
setMonitoringForTests({ sink: { out: () => {}, err: (line) => console.error(line) } });
