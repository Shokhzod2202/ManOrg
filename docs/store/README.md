# store.haydar.store

The halal store and distributor platform: a connected B2B marketplace where **stores** order from
**distributors** (and producers such as the bakery) at their own price, keep stock and expiry dates
in check, and run their staff; distributors keep one catalog with halal certificates, price tiers
and orders from every store they serve. A **system admin console** looks after every organization
and account on the platform.

It lives in this repository next to the Bakery app and shares its API, database and accounts, so
one person can run a bakery, a store and a warehouse with one sign-in. Its screens are separate
apps in their own folders; the Bakery app is unchanged.

- Design: [DESIGN.md](DESIGN.md) (approved 2026-12-04)
- Decisions, implementation choices and what is not built yet: [DECISIONS.md](DECISIONS.md)
- The Bakery app: [the root README](../../README.md); rules for all code: [CLAUDE.md](../../CLAUDE.md)

## What is built

| Step  | What                                                                                                                                                              | Code                                                                                      |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| M0    | Distributor organization type; system admins (separate table) with read access to every organization and account, and an access log                               | `apps/api/src/platform-admin`, `apps/api/scripts/platform-admin-add.ts`                   |
| M1    | Distributor catalog: product code, pack size, halal status and certificate, hide, availability, barcodes, shelf life; named price tiers; directory; store linking | `apps/api/src/market/catalog.*`, `tier-pricing.ts`                                        |
| M2    | Stores order from distributors with the existing order, delivery and payment flow at their tier price                                                             | `orders`, `deliveries`, `finance/pricing.ts`                                              |
| M3    | Inventory: locations, lots with expiry, append-only movements, stock in/out, counts, delivery in/out, expiry alerts, barcode lookup                               | `apps/api/src/market/inventory.*`, `stock-ledger.ts`                                      |
| M4    | Operation manuals (the new app's name for recipes) and expenses (its name for ingredient costs); shifts and punch cards for the new types                         | `apps/api/src/market/workplace.*`                                                         |
| M5    | AI keys limited to areas and with an end date; plans and subscriptions; suspension; account support; announcements and ads with consent                           | `apps/api/src/agents/scopes.ts`, `platform-admin/support.service.ts`, `src/announcements` |
| Web   | store.haydar.store for stores and distributors                                                                                                                    | `apps/market-web`                                                                         |
| Admin | System admin console                                                                                                                                              | `apps/admin-web`                                                                          |
| Phone | Haydar Store app: the website plus the camera as a barcode scanner                                                                                                | `apps/market-mobile`                                                                      |

Waiting for the product owner's POS spec: the handheld POS (M6, design section 7a) and sales
reports and forecasting (M7).

## The apps

| App                  | Port | Who uses it                      | Screens                                                                                                                                                                                                                     |
| -------------------- | ---- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/market-web`    | 3100 | Store and distributor staff      | Landing, sign-up (store or distributor), sign-in, join a workplace, home, products, price tiers, stores, suppliers, place an order, orders and deliveries, inventory, operation manuals, expenses, staff, AI keys, settings |
| `apps/admin-web`     | 3200 | The system admin (product owner) | Overview, organizations (subscription, suspend, ownership), accounts (password reset, sign out everywhere), plans, announcements and ads, access log                                                                        |
| `apps/market-mobile` | Expo | Store and distributor staff      | store.haydar.store in the app, with the phone camera for barcodes                                                                                                                                                           |

The organization switcher in market-web lists every organization of the account. A bakery
(producer) opens the Bakery app at `NEXT_PUBLIC_BAKERY_APP_URL` until the two apps merge (decided
2026-12-04).

## Run it locally

Start the API and database as in the [root README](../../README.md) (`pnpm infra:up`,
`pnpm db:migrate`, then the API on :3001). Then:

```bash
pnpm --filter @manorg/market-web dev     # http://localhost:3100
pnpm --filter @manorg/admin-web dev      # http://localhost:3200
pnpm --filter @manorg/market-mobile dev  # Expo; set expo.extra.webUrl in app.json for your machine
```

Make yourself a system admin (the API can never do this; only someone with database access can):

```bash
pnpm --filter @manorg/api platform-admin:add you@example.com owner     # or: support
pnpm --filter @manorg/api platform-admin:add you@example.com --revoke
```

Anyone else who opens the admin console, or calls `/api/v1/platform-admin/*`, gets "not found".

### Environment

| Variable                     | App                      | Default                       | What                                                          |
| ---------------------------- | ------------------------ | ----------------------------- | ------------------------------------------------------------- |
| `API_ORIGIN`                 | market-web, admin-web    | `http://localhost:3001`       | Where the web server forwards `/api/v1` and the sign-in calls |
| `NEXT_PUBLIC_API_URL`        | market-web, admin-web    | same origin                   | Only if the browser should call the API directly              |
| `NEXT_PUBLIC_BAKERY_APP_URL` | market-web               | `https://haydar.store/bakery` | Where bakery organizations open                               |
| `NEXT_PUBLIC_STORE_APP_URL`  | web (Bakery app)         | `https://store.haydar.store`  | Where distributors created in the Bakery app's Settings open  |
| `REFRESH_TOKEN_TTL_DAYS`     | market-web, admin-web    | `30`                          | Life of the sign-in cookie; match the API                     |
| `expo.extra.webUrl`          | market-mobile (app.json) | `https://store.haydar.store`  | The site the phone app opens                                  |

The API needs nothing new. Announcements are sent by the `announcements-send` job and expiry
alerts by `stock-expiry`, both with the other jobs on the instance that has `JOBS_ENABLED=true`.

## Deploying

- `store.haydar.store` → `apps/market-web` (`pnpm --filter @manorg/market-web build && ... start`).
- The admin console on its own host name that is not linked from anywhere, for example
  `admin.haydar.store` → `apps/admin-web`. It sends `noindex`.
- Both forward `/api/v1` to the same API as the Bakery app (`API_ORIGIN`), so no CORS is needed.
- Migrations `20261219100000` to `20261219140000` only add tables, columns, enum values, functions
  and policies; they are safe on the live Bakery database (rule 10). They seed one plan, `beta`.
- Phone app: `eas build` in `apps/market-mobile` (bundle id `store.haydar.app`).

## Tests

```bash
pnpm --filter @manorg/api test                          # all API tests, including the store platform
pnpm --filter @manorg/api exec vitest run test/api/market   # only the store platform
pnpm --filter @manorg/market-mobile test                # phone bridge
```

The store platform's API tests are in `apps/api/test/api/market/`: platform admin, catalog and
ordering at tier prices, inventory, manuals and expenses, and admin tools (AI key areas, plans,
suspension, support actions, announcements and ad consent). Every new table is in the
row-level-security and tenant-isolation suites.

Browser checks, with the API, market-web and admin-web running against a development database:

```bash
SHOTS_DIR=/tmp node apps/market-web/e2e/flow.cjs   # distributor and store sign up, link, VIP price, order, delivery, stock
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=... SHOTS_DIR=/tmp node apps/admin-web/e2e/flow.cjs
```

## API

Everything is in [`packages/contracts/openapi.yaml`](../../packages/contracts/openapi.yaml), tagged
`market`, `platform-admin` and `announcements`. The main groups:

- `/market/products`, `/market/price-tiers`, `/market/customers`, `/market/profile`,
  `/market/directory`, `/market/suppliers` (catalog, pricing, linking)
- `/market/stock/*` (inventory), `/market/manuals`, `/market/expenses`, `/market/subscription`
- `/orders`, `/deliveries`, `/payments` (shared with the Bakery app)
- `/agent-keys` with `scopes` and `expiresInDays` (AI keys)
- `/announcements` and `/announcements/consents` (what a person sees, and their ad consent)
- `/platform-admin/*` (system admin only)

An AI assistant connects with `Authorization: Bearer <key>` and `X-Organization-Id`, and reads the
API description from `GET /api/v1/openapi.yaml`. Keys never delete anything.
