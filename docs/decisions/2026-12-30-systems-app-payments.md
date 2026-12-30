# Payments in the HAYDAR SYSTEMS phone app (owner, 2026-12-30)

**Decision.** The app draws a supplier's Finance tab for stores and the Payments page for stores and distributors.

- A store sees what it owes, sends a payment with its receipt, confirms or returns a payment the supplier logged, and withdraws one the supplier has not checked. A distributor checks payments and sees what each store owes.
- Confirming a payment asks for the face or finger first. Sending, withdrawing and returning one do not ask: they never lower a balance.
- The receipt comes from the phone's own picker, by pasting a screenshot, or as a PDF. HayPay and HAYDAR SYSTEMS use the same picker.
- "Ask stores to pay" still opens the website, signed in.
- Dates start on the settlement period running now, or on this month, as on the website.

**Why.** The owner approved the native app plan: payments inside the app, and face or fingerprint before approving money.

**Where.** `apps/systems/src/pages/payments.tsx`, `apps/systems/src/parts/money/`, `packages/app-native/src/proof.tsx`; rules shared with the website in `apps/market-web/src/lib/finance-rules.ts`.
