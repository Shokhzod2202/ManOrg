# A store and the supplier with access can write to each other (owner, 2026-12-29)

**Decision.** While a supplier looks after a store's page, both have a Chat tab: the store on the
supplier's page, the supplier on the shared list. It is the chat connected partners already have.

- They are not connected by it. The store does not appear twice in Suppliers, and the documents and
  business details partners share stay behind a connection.
- A pair that is also connected keeps its one chat.
- It starts when the supplier accepts and stops when the access ends. The messages stay, and are
  there again if access is given again.
- Without access there is no Chat tab: nobody would read it.
- Today → chat and the notices open it on the page each side has.

**Why.** From the approved plan (issue 167): "Chat inside Haydar needs someone on the other
side, so a Manual supplier keeps its Telegram group until the real supplier joins."

**Where.** `chatPair` and `chats` in `apps/api/src/market/partners.service.ts`,
`apps/market-web/src/components/chat.tsx`, the two pages.
