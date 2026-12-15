# The Actions needed chip fits long titles and reads in Night (owner, 2026-12-15)

**Decision.** The chip's waiting state (`.due`) takes its background and border from the theme's own
`--card`, `--red` and `--line` through `color-mix`, instead of a fixed white gradient. The title
ends in "…" when it is wider than the room left, and the red count and the green check keep their
size.

**Why.** In Night the waiting chip was white under light text, so the title could not be read. In
Uzbek (and Russian, coming next) the title ran under the check mark.

**Where.** market-web `globals.css` `.inbox-actions`, `.inbox-count`, `.inbox-ok`
