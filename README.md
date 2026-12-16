# Organization Management App

Multi-organization app for a bakery's daily operations: shifts and punch cards, daily output,
photo-proof tasks, ingredient ordering, next-day contractor orders and deliveries.

- Spec: [`docs/SPEC.md`](docs/SPEC.md) (source of truth)
- Decisions and the spec defaults the code relies on: one file each in
  [`docs/decisions/`](docs/decisions/README.md) from 2026-12-15, and the earlier table in
  [`docs/DECISIONS.md`](docs/DECISIONS.md)
- Rules for contributors and agents: [`CLAUDE.md`](CLAUDE.md)
- The store and distributor platform (store.haydar.store), which shares this API and database:
  [`docs/store/README.md`](docs/store/README.md)

## Layout

| Path                 | What                                                                 |
| -------------------- | -------------------------------------------------------------------- |
| `apps/api`           | NestJS REST API under `/api/v1`, Prisma, PostgreSQL                  |
| `apps/web`           | Next.js web app for admins and contractors                           |
| `apps/mobile`        | Expo (React Native) app for employees                                |
| `apps/market-web`    | store.haydar.store: stores and distributors (docs/store)             |
| `apps/admin-web`     | System admin console for the whole platform (docs/store)             |
| `apps/market-mobile` | Haydar Store phone app with barcode scanning (docs/store)            |
| `apps/client-web`    | haydar.store/client: clients scan, pay and show a pass (docs/client) |
| `packages/contracts` | `openapi.yaml` (the API contract) and the types generated from it    |
| `packages/ui`        | Design tokens shared by web and mobile                               |
| `packages/config`    | Shared TypeScript, ESLint and Prettier config                        |
| `infra`              | Docker Compose for PostgreSQL 16 and Redis                           |

## Run it locally

Needs Node 22, pnpm 10 and Docker.

```bash
pnpm install                      # also generates the Prisma client
cp .env.example .env              # then set JWT_ACCESS_SECRET and JWT_REFRESH_SECRET:
                                  #   openssl rand -hex 32
pnpm infra:up                     # PostgreSQL 16 and Redis (infra/docker-compose.yml)
pnpm db:migrate                   # apply migrations
pnpm db:seed                      # development only: Sunrise Bakery + City Cafe, password Password123!
pnpm dev                          # API :3001, web :3000, Expo dev server
pnpm db:demo                      # optional, with the API running: products, contractors, orders
pnpm test                         # unit, integration and tenant-isolation suites
```

Seed accounts: `admin@sunrise.test` (bakery admin), `mina@sunrise.test` and `joon@sunrise.test`
(employees), `admin@citycafe.test` (contractor admin).

Open http://localhost:3000 and sign in. On a phone, or a browser narrower than 760 px, the
website looks like the phone app. The kitchen TV view is http://localhost:3000/wall.

Browser checks (with the API, web app and demo data running): `pnpm --filter @manorg/web e2e`.

Try the API:

```bash
curl -s localhost:3001/api/v1/auth/login -H 'content-type: application/json' \
  -d '{"email":"admin@sunrise.test","password":"Password123!"}'
# then send Authorization: Bearer <accessToken> and X-Organization-Id: <organization id from GET /me>
```

Tests use a separate database, `manorg_test`, created and migrated automatically.

## Telegram notifications

The bot (@haydar_inc_bot) sends each person the same notifications they see in the app. People
connect in **Settings → Telegram → Connect Telegram**, which opens the bot with a one-time code;
`/stop` in the chat or **Disconnect** in Settings ends it.

1. Put the BotFather token in the server's environment as `TELEGRAM_BOT_TOKEN` (never in git).
2. Sending runs with the other jobs: `JOBS_ENABLED=true` on one API instance.
3. Receiving `/start` and `/stop`:
   - Production (public https API): set `TELEGRAM_WEBHOOK_SECRET`, then register the webhook once:
     `curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" -d url=https://<api-host>/api/v1/telegram/webhook -d secret_token=$TELEGRAM_WEBHOOK_SECRET`
   - Development: `TELEGRAM_POLLING=true` (no public URL needed).
4. Set `WEB_APP_URL` to the https site so messages get an "Open Haydar" button.
5. Groups and topics (decided 2026-12-03): a bakery admin connects a group in **Settings →
   Telegram groups**. In a chat connected for one contractor, its admins write their orders as
   usual (or with `/order`) and press Confirm; completed and corrected deliveries are posted there.
   To read ordinary messages the bot must be a group admin, or have privacy mode off in BotFather
   (`/setprivacy` → Disable, then remove and re-add the bot to the group). Free-text orders use
   the AI model of the in-app bot (`LLM_PROVIDER`); without it plain "name number" lines work. Webhooks must receive `callback_query` updates (the
   default); if the webhook was set with `allowed_updates`, set it again with
   `-d allowed_updates='["message","callback_query"]'`. Polling asks for both already.

## Phone app (apps/mobile)

A thin Expo app: the website in a WebView, plus the arrival reminder and push notifications that
a web page cannot do while closed. Set `extra.webUrl` (the https site) and `extra.eas.projectId`
in `apps/mobile/app.json`, then `pnpm --filter @manorg/mobile dev` for a development build, or
`eas build`. Push needs the Expo project's FCM and APNs credentials. See `docs/PHASE2.md` for the
manual checks on real phones.

## AI bot

Set `LLM_PROVIDER=anthropic` (Claude, default model `claude-opus-5-5`) or `xai` (Grok, set
`LLM_MODEL`), and `LLM_API_KEY`, in the server's environment. Admins use it on the Bot screen;
every change is previewed and applied only on Confirm. Weekly check on the real model (spends
tokens): `node scripts/bot-live-check.mjs` with `API_URL` and an admin's sign-in.

## Outside bots (Grok and other agents)

The owner makes an API key in Settings → "API keys for bots": **Read only** or **Read and
change**, then presses "Copy setup for your bot" and pastes it into the bot. The bot calls the
same REST API as the apps with `Authorization: Bearer mok_…`; no `X-Organization-Id` is needed.

- Start with `GET /api/v1/agent/whoami`; the whole API is described at `/api/v1/openapi.yaml`.
- A key acts as the bot in its one organization: Bot permissions apply, owner-only data stays
  hidden, `DELETE` is always refused, and read keys may only `GET`.
- Every change is in the audit log as the bot, with the key as actor, on behalf of the owner.
- Deleting the key in Settings stops it at once. At most `AGENT_REQUESTS_PER_MINUTE` (default 120)
  requests a minute per key.

## Other commands

```bash
pnpm lint && pnpm typecheck && pnpm format:check
pnpm contracts:gen   # regenerate types after editing packages/contracts/openapi.yaml
pnpm build
pnpm check:requirements           # every requirement ID in the spec has a test
pnpm --filter @manorg/web e2e     # browser checks (API and web running); loads demo data first
# performance targets (spec section 13), against a second API with a high sign-in limit:
#   AUTH_RATE_LIMIT_PER_MINUTE=100000 PORT=3002 pnpm --filter @manorg/api dev &  node scripts/perf.mjs
```

## Production on Windows

The public Mini App is the Docker stack in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). It listens
on `127.0.0.1:4317` only. PostgreSQL and Redis stay on the compose network and are not published
on the host.

## Status

Phases 0, 1, 2 and 3 are done in code: the API and one responsive web app for admins, employees
and contractors (on a phone it looks like the phone app), with Telegram notifications, scheduled
jobs on Redis, the AI bot manager, the arrival reminder and a phone app with push; in phase 3,
product prices with payments and settlements (`docs/F-001.md`), repeating tasks, and English,
Korean and Uzbek. The checks from spec section 13 run for all of it (requirement traceability,
tenant isolation, browser flows, performance). What is left before launch needs accounts, hosting
or the pilot day; see `docs/PHASE1.md`, `docs/PHASE2.md` and `docs/PHASE3.md`. Every default and
choice the code relies on is in `docs/decisions/` (from 2026-12-15) and `docs/DECISIONS.md`.

On the Windows production host (`infra/production`, `docs/DEPLOYMENT.md`) the same web app
also opens as a Telegram Mini App and signs in with Telegram.
