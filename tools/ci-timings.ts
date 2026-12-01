// Prints a Markdown table of the slowest tests in a Playwright JSON report.
// Usage: bun tools/ci-timings.ts <report.json> <title> [count]
import { readFileSync } from 'node:fs';

type Result = { duration: number };
type Spec = { title: string; file: string; tests: { results: Result[] }[] };
type Suite = { title: string; suites?: Suite[]; specs?: Spec[] };

const [reportPath, title = 'Browser tests', countArg = '15'] = process.argv.slice(2);
if (!reportPath) {
  console.error('Usage: bun tools/ci-timings.ts <report.json> <title> [count]');
  process.exit(1);
}

const report = JSON.parse(readFileSync(reportPath, 'utf8')) as { suites?: Suite[] };
const rows: { name: string; file: string; ms: number }[] = [];
const walk = (suite: Suite) => {
  for (const spec of suite.specs ?? []) {
    const ms = spec.tests.flatMap((t) => t.results).reduce((sum, r) => sum + r.duration, 0);
    rows.push({ name: spec.title, file: spec.file, ms });
  }
  for (const child of suite.suites ?? []) walk(child);
};
for (const suite of report.suites ?? []) walk(suite);

rows.sort((a, b) => b.ms - a.ms);
const total = rows.reduce((sum, row) => sum + row.ms, 0);
const seconds = (ms: number) => (ms / 1000).toFixed(1);
const cell = (text: string) => text.replaceAll('|', '\\|');

console.log(`### ${title}`);
console.log('');
console.log(`${rows.length} tests, ${seconds(total)} s of test time.`);
console.log('');
console.log('| Test | File | Seconds |');
console.log('| --- | --- | ---: |');
for (const row of rows.slice(0, Number(countArg)))
  console.log(`| ${cell(row.name)} | ${cell(row.file)} | ${seconds(row.ms)} |`);
