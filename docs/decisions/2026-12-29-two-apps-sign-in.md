# One person, two apps: no second sign-in (owner, 2026-12-29)

**Decision.** A person who runs a store (or distributor) and a bakery goes between the store app and the Bakery app without signing in again. Signing in to the Bakery app opens the bakery, even when a store was opened last. My organizations in the store app has Open for a bakery too, and a new producer made at sign-up opens on its Today, signed in. The two apps keep separate sign-ins: the app that is left makes a one-time code (60 seconds, once, only its hash is stored), carried after the # of the address, and the other app exchanges it for its own session. API keys and the AI bot cannot make one, and a code is used only when the page was opened from one of our two apps.

**Why.** Issue #140: people with both kinds of organization were sent from the Bakery app to the store app's sign-in page, and a producer made at sign-up opened signed out.

**Supersedes.** For the Bakery app only, part of the 2026-12-06 rule that the organization opened last opens in both apps: a store opened last no longer takes the person out of the Bakery app. A link (`?org=`) or a pick still does, and the store app is unchanged.

**Where.** `apps/api/src/auth/handoff.service.ts`, `POST /me/session-handoff`, `POST /auth/handoff`, `apps/web/src/lib/{handoff,pick-org,links}.ts`, `apps/market-web/src/lib/handoff.ts`, `apps/web/e2e/two-apps.cjs`.
