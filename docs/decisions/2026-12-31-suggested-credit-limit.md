# A suggested credit limit (owner, 2026-12-31)

**Decision.** Under the credit limit field of a store, a distributor's admin sees a suggested limit and how it was made: the most the store owed at the end of a day in the last 90 days and then paid back, plus one usual (median) delivery, rounded up to ₩10,000. A debt that was not paid back never raises it. "Use this" only fills the field; nothing is set until Save. There is no suggestion with fewer than 3 deliveries or 3 approved payments, for a store that never paid back all it owed, or with Smart defaults off. The store never sees it, and an AI assistant can read it with the same permission.

**Why.** The owner asked to "go ahead with future development plans". `docs/roadmap.md`: "a limit suggested from how a store pays is an idea."

**Where.** `apps/api/src/orders/credit-suggestion.ts`, `suggestion` in `store-credit.service.ts`, `apps/market-web/src/components/store-credit.tsx`, the AI tool `suggest_store_credit`.
