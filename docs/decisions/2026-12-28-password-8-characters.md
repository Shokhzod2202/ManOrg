# Passwords need at least 8 characters (owner, 2026-12-28)

**Decision.** 8 characters are enough for a password, in every app and everywhere one is set: sign-up for bakeries, stores, distributors and HayPay clients, a changed password in Settings, and a new password from the emailed link. The forms say so before sending. Existing passwords keep working.

**Why.** The store and HayPay sign-up forms let 8 characters through while the server asked for 10, so a new person with 8 or 9 got an error. The owner: 8 characters are enough.

**Supersedes.** "Passwords need at least 10 characters" in `docs/DECISIONS.md`. The sign-in limit in that row stays.

**Where.** `password` in `apps/api/src/auth/auth.schemas.ts` (the one rule every route uses), `packages/contracts/openapi.yaml`, and the forms in `apps/web`, `apps/market-web` and `apps/client-web`.
