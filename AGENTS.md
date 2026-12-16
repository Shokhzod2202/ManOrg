# Instructions for coding agents

This file is for every coding agent working in this repository (Cursor, Codex, Grok, Claude and
others). Claude also reads `CLAUDE.md`; the rules there apply to every agent.

## Read first

1. `CLAUDE.md`: the project's non-negotiable rules, standing product thinking and workflow.
2. `docs/critical-flows.md`: the buttons every store and distributor relies on every day, ranked,
   with their files, tests and rules. **Read it before touching any file it lists.**
3. `docs/roadmap.md`: every future feature and idea the owner has discussed, with the problem
   each solves and its status. Build nothing from it unless the owner asks; add new ideas there.
4. `docs/SPEC.md` and `docs/design/UX-PRINCIPLES.md` for the feature you are changing.
5. `docs/unmanned-store-security-plan.md` before any work on store cameras, loss prevention, the
   POS screen reader or spoken payment confirmations. The repository is public: no camera
   addresses, passwords, bank details or other secrets in it.

## Critical flows (owner, 2026-12-16)

- The order loop comes first: a store's **Place order**, the distributor's **Start processing**
  and **Check and confirm**, **Complete the Delivery**, and the store approving and receiving the
  delivery. One stuck order makes a distributor stop trusting the system.
- Never hide, move, rename or restyle those buttons as a side effect of other work. Keep their
  test ids and English labels.
- They must be fully visible and tappable above the tab bar on a 360x640 phone and a 390x844
  phone, in all four looks, and in English, Korean, Uzbek and Russian.
- Each organization's data stays its own (row-level security, isolation tests for every
  endpoint). Permissions are checked on the server.
- Run the checklist in `docs/critical-flows.md` before calling a pull request ready, and name the
  flows you touched in its description.
- When you see a way to make these flows safer or easier, add one dated line to the Ideas section
  of `docs/critical-flows.md`. Do not build an idea without the owner's request.
- `apps/market-web/src/lib/critical-flows.test.ts` fails if a tier 1 button disappears. If a change
  really removes or renames one, update the doc and the test together and say why.

## Pull requests (owner's rules)

- Agents write code and open pull requests only. They never merge, deploy, or push to `main` or
  `cursor/windows-prod-phase3`; the owner's bot reviews, merges and deploys.
- Branch from the latest `main`, keep pull requests small, and merge `main` into the branch before
  calling it ready. Do not leave drafts lingering: mark the pull request ready when it is done.
- Migrations only add, with unique, later timestamps (CLAUDE.md rule 10). Never edit `apps/*/src/lib/base-path.ts`.
- Each decision is its own file in `docs/decisions/` (see `docs/decisions/README.md`).
