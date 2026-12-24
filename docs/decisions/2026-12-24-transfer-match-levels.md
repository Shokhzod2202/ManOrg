# Bank transfer match levels, typos and linking by hand (owner, 2026-12-24)

**Decision.** Bank SMS auto-confirm uses three levels, all counted between when the deposit
message arrived and when the client marked the transfer sent, in either order:

| Level  | Name share | Amount                 | Time      |
| ------ | ---------- | ---------------------- | --------- |
| Low    | 0%         | 95% to 105% of the sum | 5 minutes |
| Normal | 30%        | 95% to 105%            | 2 minutes |
| High   | 50%        | exact                  | 1 minute  |

- A one-letter typo (one letter added, missing or changed) in a word of 6 letters or more counts,
  only when the amount is exact. "Tsshtemirov Javokhir" and the bank's "TASHTEMIRO" now match.
- When several transfers pass, the only one with the exact amount wins; otherwise a person decides.
- Anything that does not pass still stays in To check for the 48-hour window, marked SMS received.
  A transfer is never rejected from a message.
- When a person approves (or approves again) a purchase or coupon transfer, the bank message that
  was waiting for it is linked: not used yet, from 30 minutes before "sent" (at most 48 hours ago),
  95% to 105% of the amount, the exact amount first, then the nearest in time. It reads "Approved
  by a person" (matchKind `by_hand`) and the audit row names the message.
- The transfer proof line says "No screenshot: this transfer is checked by name and amount."

Interpretations recorded here: "amount 95%" is a band either side (95% to 105%); 100 means
exact. The old 2026-12-11 Low rule (20% name, 90% to 110%) is replaced.

**Why.** The 24 Dec transfer from Tashtemirov Javohir (₩6,555) was not approved: the client
typed "Tsshtemirov", the bank cut the name to 10 letters, and the cut-off check needs the same
letters, so the name scored 0%. The person who approved it by hand left the SMS showing "Needs
a person", because manual approval never linked the message.

**Where.** `apps/api/src/checkout/bank-sms.match.ts` (levels, band, time, tie-break),
`bank-sms.parse.ts` (typo rule), `bank-sms.link.ts` (link by hand, called from
`checkout.service.ts`), migration `20270224100000_bank_sms_linked_by` (one nullable column),
`apps/market-web/src/components/bank-sms-settings.tsx`, `lib/deposits.ts`.
