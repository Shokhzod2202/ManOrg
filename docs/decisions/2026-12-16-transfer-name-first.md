# Name-first bank transfer when the bank SMS confirms payments (owner, 2026-12-16)

**Decision.** When a store has automatic bank SMS confirmation on, the HayPay pay page asks only for the name on the transfer. There is no screenshot, and the name is required, with a short reason why. "I have sent it" stays off until the name is filled in. The page then waits up to 1 minute for the SMS:

- If the SMS matches, the page shows "Payment confirmed ✅".
- If it doesn't, the page asks "Did you send the money from this name?" with **Yes** and **Correct the name**. A corrected name is matched again against the stored bank messages (`POST /client/purchases/{id}/sender-name`, audited).
- If it is still not confirmed, the client adds a screenshot (`POST /client/purchases/{id}/manual-check`, audited). Staff are notified ("check it by hand"), and the client gets a **waiting pass** and may leave.
- When staff scan the waiting pass, it shows amber: "Payment under manual check". The purchase stays waiting for payment. The store approves or rejects it later in Handheld checkout, and an unpaid purchase stays on the record.

When SMS confirmation is off, the old way is unchanged: the screenshot and the name are both required.

**Why.** Most transfers are confirmed by the SMS within seconds, so the screenshot is extra work for the client. The name is what the match needs. A failed match is usually a different name on the account, so asking about the name first fixes most failures without staff. The owner chose "leave, check later" over making the client wait at the door.

**Where.**

- API:
  - `apps/api/src/client/client.service.ts` (`sent`, `correctSender`, `manualCheck`, `pass`)
  - `apps/api/src/checkout/checkout.service.ts` (`checkPass`)
  - `apps/api/src/checkout/core.ts` (`markPaid` closes a used waiting pass)
- Migration: `20270210100000_transfer_manual_check` adds `client_purchases.manual_check_at` (additive).
- HayPay: `apps/client-web/src/components/sms-check.tsx` and `apps/client-web/src/app/app/purchases/[id]/page.tsx`.
- Store scanner: `apps/market-web/src/components/pass-check.tsx`.
- Tests: `apps/api/test/api/transfer-name-first.test.ts`.
