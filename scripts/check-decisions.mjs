// Decided 2026-12-15 (owner): new decisions are one file each in docs/decisions/, so pull requests
// stop clashing on the bottom of the table in docs/DECISIONS.md. This checks each file's name and
// its three parts, and that the old table gets no rows dated after 2026-12-15.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const dir = join(root, 'docs/decisions');
const problems = [];

const files = readdirSync(dir).filter((f) => f !== 'README.md');
for (const f of files) {
  if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*\.md$/.test(f)) {
    problems.push(`${f}: name it YYYY-MM-DD-short-topic.md (lowercase words joined by -)`);
    continue;
  }
  const text = readFileSync(join(dir, f), 'utf8');
  if (!/^# .+\(owner, \d{4}-\d{2}-\d{2}\)\s*$/m.test(text.split('\n')[0] ?? ''))
    problems.push(`${f}: the first line is "# Title (owner, YYYY-MM-DD)"`);
  for (const part of ['**Decision.**', '**Why.**', '**Where.**'])
    if (!text.includes(part)) problems.push(`${f}: missing ${part}`);
}

// The old table is the record up to 2026-12-15; later decisions go in docs/decisions/.
const table = readFileSync(join(root, 'docs/DECISIONS.md'), 'utf8');
for (const m of table.matchAll(/^\| \*\*.*?\((?:owner|[^)]*), (\d{4}-\d{2}-\d{2})\)/gm))
  if (m[1] > '2026-12-15')
    problems.push(`docs/DECISIONS.md: the row dated ${m[1]} belongs in docs/decisions/ instead`);

if (problems.length) {
  console.error(
    `Decisions: ${problems.length} problem(s)\n${problems.map((p) => `  - ${p}`).join('\n')}`,
  );
  process.exit(1);
}
console.log(`Decisions: ${files.length} file(s) in docs/decisions/ look right.`);
