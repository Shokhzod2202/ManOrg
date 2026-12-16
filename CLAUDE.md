# Organization Management App

Multi-organization app for a bakery's operations: shifts and punch cards, daily output (personal and team), photo-proof tasks, ingredient ordering, next-day contractor orders and deliveries, and an AI bot manager.

## Source of truth
- `docs/SPEC.md` is the full spec (requirements with IDs, roles and permissions, business rules, data model, API, screens, test plan, roadmap). Read it before any work.
- `docs/F-001.md` is the approved feature change log for delivery-based financial tracking (prices, payments, settlements). It adds to `docs/SPEC.md` and is built after the MVP gate, once delivery management exists. Key rules: money uses actual delivered quantities, only approved payments change the official balance, closed settlement periods are never recalculated, every payment action is audited.
- If code and spec disagree, stop and ask. Do not silently change the spec.
- Open questions are listed in spec section 4 with defaults. Use the defaults and record each one you rely on as a decision file (see below).

## Critical flows (owner, 2026-12-16)
- `docs/critical-flows.md` lists the buttons every store and distributor relies on (Place order, processing and confirming an order, completing and receiving a delivery, payments, sign-in and joining), with their files, tests and rules.
- Read it before touching any file it lists. Never hide, move, rename or restyle those buttons as a side effect; they must work on a 360x640 phone and in all four languages.
- Run its checklist before calling a pull request ready, and add one line to its Ideas section when you see a way to make these flows safer or easier.
- `docs/roadmap.md` records every future feature and idea the owner has discussed (problem, idea, status). Read it before planning a feature, build nothing from it unless asked, and add new ideas there.
- `apps/market-web/src/lib/critical-flows.test.ts` fails if a tier 1 button disappears; update the doc and the test together, with the reason.

## Unmanned store security (owner, 2026-12-16)
- `docs/unmanned-store-security-plan.md` is the step-by-step plan for camera alerts, POS matching and spoken transfer confirmations in the owner's unmanned store. Read it before any work on cameras, loss prevention, the POS screen reader or the store speaker, and build a phase only when the owner asks.
- The repository is public: never commit camera or IP addresses, passwords, bank details, tokens or the store's address.

## Design rules
- `docs/design/UX-PRINCIPLES.md` holds the UX rules for every screen (owner, 2026-12-07): smart defaults, goal gradient, value first, IKEA effect, loss aversion, contrast effect, each with honest-use limits. Read it before building or changing any screen, and run its checklist before calling a screen done.

## Standing product thinking (owner, 2026-12-10)
Apply these to every feature and screen, in every app, even when a request does not mention them.

**Smart defaults that learn**
- Find the choices a person repeats: a report view, dates, quantities, a supplier. Learn them and open on what they usually pick.
  - Choices are stored per person and organization in `user_habits`, through `useHabit` (`apps/market-web/src/lib/habits.ts`).
  - Data such as orders gives predictions; see the usual order guess in `src/market/usual-order.ts`.
- A guess is always visible and changeable before saving, and never saves on its own.
  - The pattern is a grey guess with ✕ (sets 0) and ✓ (makes it real: bold, short glow), plus "accept all".
  - Say on screen when something opened on a learned default.
- Track only named choices, from an allow-list of keys and values. Nothing else is tracked.
- Every learned item shows in Settings → Smart defaults (Smart Default Data), which has an on/off switch (`preferences.smartDefaults`) and Clear.
- Never learn or default money in someone's disfavour or any form of consent (UX-PRINCIPLES limits).

**AI-focused development**
- Every complex or repetitive job should be doable by the owner's own AI assistant.
  - Expose it as an MCP tool in `apps/api/src/mcp/tools.ts`, with the same permission checks as a person, audited, and no delete tools.
  - Bulk and back-dated inputs need idempotency keys.
- Screens for such jobs carry a ready prompt card (`components/ai-prompt.tsx`, prompts in `lib/ai-prompts.ts`): a small scrolling box with Copy.
  - The card tells admins how to connect an assistant when none is connected, and tells staff to ask an admin.
  - Prompts are in English, name only real tools with their real inputs, say what to hand back when the assistant is not connected, and end in the person's language.
- When a user drafts a prompt, check its details against the real limits (sizes, formats, tools, names) and correct it.

**OpenAPI and contracts with every change**
- Each new or changed endpoint updates `packages/contracts/openapi.yaml` in the same commit, then `pnpm gen`.
  - The entry includes 400/401/403/404 where they apply and `x-tenant-scoped`, and its description states the decision behind it.
- Each endpoint has API tests: permissions, organization isolation (RLS fixtures), validation.
- Record each decision as its own file in `docs/decisions/` (`YYYY-MM-DD-short-topic.md`; template in `docs/decisions/README.md`), never as a new row in `docs/DECISIONS.md`, which is the record up to 2026-12-15 (owner, 2026-12-15). Translate every new label (ko, uz).

## Stack (from spec section 6)
- Monorepo, TypeScript, pnpm: `apps/api` (NestJS, REST, OpenAPI), `apps/web` (Next.js), `apps/mobile` (Expo React Native), `packages/contracts` (openapi.yaml + generated types), `packages/ui`, `packages/config`, `infra/`.
- PostgreSQL 16 with row-level security, Prisma migrations. Redis + BullMQ for jobs. S3-compatible storage for task photos.
- Default timezone Asia/Seoul; store UTC.

## Non-negotiable rules
1. Every business table has `organization_id`. Enforce isolation with RLS and test it. No endpoint may return another organization's rows.
2. Permissions are checked on the server from the matrix in spec section 2. The client never decides access.
3. Time comes from the server only. Never trust client timestamps for punches.
4. Every manual edit (punch, order, delivery, role) writes an `audit_log` row with old value, new value, actor and time.
5. Task photos are camera capture only; the API rejects gallery uploads.
6. Location never punches automatically. Phase 2 only.
7. The AI bot is phase 2. It uses the same API and permission checks; no delete tools.
8. "Next order" means the order due for delivery next, never the order dated tomorrow. Today's Orders and My Orders select by delivery due and must not change at midnight, so night shifts see one stable list (spec TOD-1 to TOD-7).
9. Validate every request body with a schema. No business logic in route handlers; use service modules.
10. The app is tested with real data: migrations only add. Never drop a column, table or type, empty a table, delete rows or change a column's type; leave unused columns in place (marked unused in `schema.prisma`) so a rollback stays possible. A destructive change needs the product owner's written approval in the migration (`test/migrations.test.ts` enforces this).

## Workflow
- Work one requirement ID at a time (e.g. SHF-3); Conventional Commits.
- Branches (owner, 2026-12-08): all work is commits on `develop`, with one open PR from `develop` into `main`. No feature branches or extra PRs. After each deploy, update `develop` from `main` and continue.
- Definition of done: acceptance criteria covered by tests, permission checks and audit entries present, empty/loading/error states built, OpenAPI updated, lint and type check clean.
- Commands: `pnpm install`, `pnpm dev`, `pnpm test`, `pnpm db:migrate`, `pnpm db:seed`.

## Phase plan
- Phase 0 (weeks 1-2): repo, CI, database, auth, organizations and memberships.
- Phase 1 MVP (weeks 3-12): accounts and approvals, shifts, punch cards, dashboards, output and teams, tasks, products, ingredients, orders, deliveries.
- Phase 2: location notification, AI bot. Phase 3: recurring tasks, prices on orders, more languages.
