# Payments the seller logs count at once; the store is only told (owner, 2026-12-24)

**Decision.** A payment the seller (bakery, producer) logs as received from a store no longer
waits for the store's confirmation.

- **Log:** it counts in the official balance at once, as approved by the seller's admin. The
  store's admins are told (in the app, and on Telegram where their rule says so).
- **Edit:** the seller changes the amount, date, note or split at any time without the store's
  confirmation. It counts at the new values, and the store is told the old and new amount.
- **Withdraw:** the seller withdraws it at any time. It stops counting, and the store is told.
- **Closed settlement periods are never recalculated (F-001):**
  - a payment dated in a closed period is not edited or withdrawn (409 PERIOD_CLOSED). It is
    reversed instead, as before, which books an adjustment in the open period;
  - a new or changed date may not be in a closed period either.
- **Unchanged:** every log, edit and withdraw writes an audit row with the old and new values.
  Payments a store sends with proof still wait for the seller's approval.
- **Payments logged before this change** that are still pending or disputed:
  - the store can still confirm or dispute them;
  - the seller can count them with **Count it now**, or edit them, and saving counts them;
  - nothing is changed in the database by this change.

**Why.** The owner: the seller logged the money it received, so asking the buyer to confirm only
delayed the balance (₩2,451,200 from Mezana Market waited on "Waiting for the store").

**Where.**

- API: `apps/api/src/finance/finance.service.ts` (logPayment, editLogged, withdrawLogged,
  logged).
- Texts: `apps/api/src/telegram/telegram.text.ts`, `apps/api/src/common/i18n.ts`.
- Screens: the bakery app's Finance → Payments (`apps/web/src/app/app/finance/page.tsx`).
  - The intro now says it counts at once.
  - Logged payments sit in Approved with Withdraw and Edit.
  - Older ones show **Count it now**.
- Notices: `apps/web/.../notifications/page.tsx`, `apps/market-web/src/lib/notices.ts`.
- Spec: amends PAY-9 to PAY-12 in `docs/F-001.md`.
- Contract: `packages/contracts/openapi.yaml`.
- Tests: `apps/api/test/api/finance.test.ts`.
