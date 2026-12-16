// `pnpm parity:coverage`: lists the EOV tests that no case ports and no
// `dropped` entry explains. It fails until porting is finished.
import { cases, dropped } from '../cases/index.ts';
import inventory from './eov-tests.json' with { type: 'json' };

const covered = new Set([...cases, ...dropped].map((c) => c.from));
const all = [...inventory.tests, ...inventory.skipped];
const missingByFile = new Map<string, number>();
for (const test of all) {
  if (covered.has(test)) continue;
  const file = test.slice(0, test.indexOf(' › '));
  missingByFile.set(file, (missingByFile.get(file) ?? 0) + 1);
}

const missing = [...missingByFile.values()].reduce((sum, n) => sum + n, 0);
for (const [file, count] of [...missingByFile].toSorted(([a], [b]) => a.localeCompare(b))) {
  console.log(`${String(count).padStart(4)}  ${file}`);
}
console.log(`${all.length - missing} of ${all.length} EOV tests covered; ${missing} missing.`);
process.exitCode = missing > 0 ? 1 : 0;
