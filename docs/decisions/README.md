# Decisions, one file each

Decided 2026-12-15 (owner): from this date every new decision is its own file in this folder,
instead of a new row at the bottom of the table in [`../DECISIONS.md`](../DECISIONS.md). Every
pull request used to add a row at the same place in that table, so whenever one merged, every
other open pull request had a conflict. Separate files never touch the same lines.

The older table stays as it is: it is the record up to 2026-12-15, and it is not moved. It is frozen: `pnpm check:requirements` fails on any added row, whatever its date. Where a
file here differs from an older row, the file here wins (it is newer); say so with a
`**Supersedes.**` line.

## How to add one

1. Make a file named `YYYY-MM-DD-short-topic.md` (the date decided, then a few lowercase words
   joined by `-`), for example `2026-12-15-order-page-next-step.md`. If the name is taken, add
   another word.
2. Fill in the template below. Keep the same plain wording as the table: what was decided, why,
   and the files that carry it out.
3. Commit it in the same pull request as the code it describes. Do not list it anywhere else:
   this folder, sorted by name, is the index.

`pnpm check:requirements` checks the names and the three parts, and that no new rows are added
to the old table.

## Template

```md
# Short title (owner, 2026-12-15)

**Decision.** What was decided, in a few sentences.

**Why.** The reason, and the limits it keeps (UX principles, CLAUDE.md rules).

**Where.** `apps/.../file.tsx`, `apps/.../other.ts`
```

Optional lines after **Where.**: `**Supersedes.**` (the older decision it replaces) and
`**Spec default.**` (the spec section 4 open question it settles).
