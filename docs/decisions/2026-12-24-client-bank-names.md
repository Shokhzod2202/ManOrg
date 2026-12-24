# Remember a client's bank name after a manual approval (owner, 2026-12-24)

**Decision.** When a person approves (or approves again) a transfer and the waiting bank SMS is
linked to it, the store remembers that SMS's deposit name for the client, unless it already passes
Normal (30%) for the sender name the client typed, or is already remembered.

- Bank SMS matching then treats a deposit from a remembered name as the client's own name (a full,
  exact match). It also breaks a tie on Low between transfers in the same amount and time.
- The auto-approve audit row says `knownName: true`; the manual approval's audit row names
  `rememberedBankName`.
- The client's page (Handheld checkout → Clients) lists "Bank names we know" with Forget. Admins
  only (`checkout.manage`). Forgetting keeps the row (`forgotten_at`), audited as
  `client_bank_name.forget`. Nothing is deleted.
- New table `client_bank_names`, per store (RLS on organization_id); one live row per client
  and name.

**Why.** Some clients' banks show a name that never matches the name they type (an account in a
family member's name, a cut-off or romanised name). The owner approved remembering it once a
person has confirmed the transfer (plan decision 2), so the same account does not need a person
every time.

**Where.** Migration `20270224120000_client_bank_names`; `apps/api/src/checkout/bank-sms.link.ts`
(remember), `bank-sms.match.ts` and `bank-sms.service.ts` (match), `checkout.service.ts`
(client detail, forget), `POST /checkout/clients/{userId}/bank-names/{id}/forget`;
`apps/market-web/src/app/app/checkout/page.tsx` (ClientBankNames).
