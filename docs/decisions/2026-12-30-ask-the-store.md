# Ask the store, in HayPay (owner, 2026-12-30)

**Decision.** The base version of "Store AI for shoppers" on the roadmap. Text only.

- A store turns it on in Handheld checkout → Clients → **Wanted** (`checkout.manage`). It is off until
  then, because it lets clients look up prices by name.
- In HayPay a signed-in client of the store writes what they look for, in English, Korean, Uzbek or
  Russian. The answer says whether the store sells it, whether it is in stock and its price; never how
  many there are.
- When it is sold out, the answer shows what is in stock of the same type, best sellers first. It also
  shows what is often bought with it, from at least two paid purchases.
- When the store never recorded a product's stock, the answer says to ask the staff. When nothing fits,
  it says so. It never guesses.
- The client can ask the store to bring something in, or to be told when it is back. Staff see each
  thing once with how many clients want it, and one answer goes to all of them.
- At most 5 products an answer and 30 questions a minute, so a price list cannot be read this way.
  Guests cannot ask.
- No outside AI service is used yet: a list of common food words covers the four languages.
- The owner's assistant has `item_requests` and `answer_item_requests`.

**Why.** The roadmap: "shoppers ask staff whether the store has an item, where it is and what it
costs, and an unmanned store has no one to ask", and "it answers only from the store's real data".

**Where.** `apps/api/src/checkout/ask-store.service.ts`, `ask-words.ts`, `/client/stores/{storeId}/ask`,
`/client/stores/{storeId}/item-requests`, `/checkout/item-requests`, `item_requests`,
`checkout_settings.ask_enabled`, `apps/client-web/src/app/app/stores/[storeId]/ask/`,
`apps/market-web/src/components/item-requests.tsx`, screenshots in `docs/ask-the-store/`. Next: the shelf
an item is on, once shelf locations are merged; voice; products recognized by camera.
