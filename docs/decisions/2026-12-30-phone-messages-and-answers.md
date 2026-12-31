# Which messages reach the phone, and answering from them (owner, 2026-12-30)

**Decision.** Everything that waits for a person's answer goes to the Haydar Systems app as a phone message, not only to the in-app list: a HayPay transfer, a coupon to glance at, a refund request, chats, order changes, delivery jobs, order reminders, payment requests. What a person switched off under Settings → Notifications stays off.

- **Approve** under a transfer, a store's payment, or a person applying to join opens the app and shows from whom and how much. Money then asks for the face or finger. "Look at it first" opens the page.
- **Reply** under a chat message sends what was typed and opens the chat.
- A store asking to buy has no button: it is approved together with its price tier.
- The message's data holds ids only. The amount is read fresh from the server, so a transfer somebody else already decided is not asked about.

**Why.** The approved plan promises "Notifications with common-answer buttons (Approve asks Face ID first)". The list of messages sent to phones was written before HayPay existed and left out new transfers.

**Where.** `apps/api/src/devices/push.service.ts`; `apps/systems/src/lib/push-answers.ts`, `parts/message-taps.tsx`, `parts/approve-from-message.tsx`.
