# The phone app's Stores pages for distributors (owner, 2026-12-30)

**Decision.** The Haydar Systems app draws the Stores list and one store's page itself.

- **Stores.** A store that asks to buy is on top and is accepted with its price tier, delivery days, cut-off and minimum order. Below, the store whose order is due first comes first. One row of filters (order status, price tiers, store groups) counts what each would show.
- **One store.** Next order with every action, Orders, Chat, Documents and Settings, the same five parts as the website. Settings are for admins.
- **On the website.** The join link, store groups and connecting a Telegram chat open the website, already signed in.
- A store's settings form on the website now says Accept and Save in the person's language; it was English for everyone.
- A producer's Orders page opens on the website until the app draws it.

**Why.** The owner asked for the whole native app, and the approved plan lists Stores among the distributor's pages. The rules for sorting and filtering are the website's own (`lib/stores.ts`), so both show the same list.

**Where.** `apps/systems/src/pages/stores.tsx`, `pages/store.tsx`, `parts/stores/`, `parts/page-tabs.tsx`, `lib/terms-text.ts`; `apps/market-web/src/lib/stores.ts`, `lib/store-terms.ts`.
