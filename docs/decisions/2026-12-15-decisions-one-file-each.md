# Decisions are one file each (owner, 2026-12-15)

**Decision.** From 2026-12-15 every new decision is its own file in `docs/decisions/`, named
`YYYY-MM-DD-short-topic.md`, with a title line and three parts: Decision, Why and Where. The table
in `docs/DECISIONS.md` stays as the record up to that date and gets no new rows.
`pnpm check:requirements` checks the file names and parts, and that the old table gets no rows
dated later.

**Why.** Every pull request added its row at the bottom of the same table, so whenever one
merged, the other open pull requests had a conflict and waited. Separate files never touch the
same lines.

**Where.** `docs/decisions/README.md`, `scripts/check-decisions.mjs`, `package.json`,
`CLAUDE.md`, `README.md`, `docs/DECISIONS.md`
