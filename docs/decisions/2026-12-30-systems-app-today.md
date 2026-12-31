# Today in the HAYDAR SYSTEMS phone app for stores and distributors (owner, 2026-12-30)

**Decision.** The app draws the whole of Today for a store and a distributor, with the website's figures.

- A store admin sees deliveries to approve, corrections, the Sales card, this week's orders, batches near their date and what the store owes. A Manager sees the same without sales and debt. Staff see their shift, tasks and batches near their date.
- The Sales card keeps the 3D bars, in the same shades as on the website. A tap on a bar opens that day. The bars rise again when the app comes back after 30 seconds.
- A distributor's admin sees the four tiles (going out today, orders this week, stock, sales) with the orders under them.
- Nothing moves when the phone asks for less motion.
- Reports open on the website, signed in.

**Why.** The owner approved the native app plan: Today inside the app, with the same colours and places as on the website.

**Where.** `apps/systems/src/pages/today.tsx`, `apps/systems/src/parts/today/`; figures shared with the website in `apps/market-web/src/lib/today-rules.ts`.
