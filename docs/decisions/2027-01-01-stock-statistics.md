# Stock page without explanations, and Stock Statistics (owner, 2027-01-01)

**Decision.** The Stock page no longer has the AI assistant card and the grey explanatory lines (worth
at shelf prices, units without a bought price, "Tap one to see those items", the note under Stopped
selling). Beside what the stock is worth there is a **Stock Statistics** button. Its page shows
numbers with a word each: worth at bought and at shelf prices, units without a price, items and units
in stock, running out, out, to order and not selling; the stock level by day for 7, 30 or 90 days
with what was stocked in, sold and changed by counts and write-offs, for the whole store or one
product; and how many products run out within 7, 14 and 30 days, with a list to search and sort. The AI
card moved to that page. Money shows only to people who may see sales.

The stock of an earlier day is worked out back from what is there now, with each movement on the day
it happened. A sale of more than was on the shelf takes only what was there.

**Why.** The owner: "Remove this kind of explanatory texts. It is unnecessary text that only
clatters. Put a "Stock Statistics" button to see Stock level numbers, prices, forecasts, history".

**Where.** `apps/market-web/src/app/app/inventory/statistics/page.tsx`,
`apps/market-web/src/components/stock-status.tsx`, `apps/market-web/src/lib/stock-statistics.ts`,
`apps/systems/src/parts/stock/overview.tsx`, `apps/api/src/market/stock-history.service.ts`
(`GET /market/stock/history`, assistant tool `stock_history`)
