# AI manager and Customer support on HayPay's Scan (owner, 2027-01-01)

**Decision.** Under the camera on Scan two buttons stand side by side, where "Type a barcode
instead" was: **AI manager** and **Customer support**. Nothing else on Scan moves.

- **AI manager** greets the shopper by name, says what the store has, the price, whether it is in
  stock and on which shelf, shows what is on sale and what is new, and takes feedback. It is the
  page "Ask the store" was, as a conversation. Feedback goes into the store's messages with that
  client, so the staff are told and can answer.
- A barcode that will not scan is typed to the AI manager, which finds the product and adds it. When
  the camera cannot be used, the field for a typed barcode shows on Scan by itself.
- **Customer support** shows the store's phone, its Telegram name and a message in HayPay. Only what
  the store gave is shown. Admins set both under Organization → Business details.
- The answers are the store's own data, never a stock count, and only when the store turned product
  questions on (Checkout → Clients → Wanted). Until then the AI manager offers to pass the question
  to the staff. The shelf is named only while the store keeps its shelves.
- No outside AI service is used: no cost per question, and nothing a shopper writes leaves the
  system.
- A guest sees Customer support as it is; the AI manager and messages ask to sign in.

**Why.** The owner asked for the two buttons "side by side", without changing "the current placement
of menus", saving space, and for an AI manager that greets the client and gives "information on
products, their placement, availability, receive a feedback".

**Where.** `apps/client-web/src/components/store-help.tsx`, `scanner.tsx`,
`apps/client-web/src/app/app/stores/[storeId]/ask/page.tsx`, `src/lib/ai-manager.ts`;
`apps/haypay/src/parts/store-help.tsx`, `app/store/[storeId]/ask.tsx`;
`apps/api/src/checkout/ask-store.service.ts` (shelf), `organizations.contact_telegram`;
`apps/market-web/src/components/org-sections.tsx`
