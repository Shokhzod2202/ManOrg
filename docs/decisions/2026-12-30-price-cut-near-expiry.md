# A suggested price cut for stock near its expiry (owner, 2026-12-30)

**Decision.** Stock → Near expiry suggests a lower price for a batch that would not sell out by its last day. The pace is the product's sales of the last 28 days, the same as in Stock status, and the batches that expire first go first. The suggestion is half price on the last day or the day before, 30% off within 3 days, 20% before that, rounded to ₩100 (₩10 below ₩1,000). It is only a suggestion: Cut the price opens a form with the price filled in, which can be changed, and nothing is on sale before Put on sale. The sale runs until the batch's expiry date and, like every sale, covers the whole product; the form says so. When the suggested price is less than what the product was last bought for, the form says that too, to people who may see sales. An expired batch gets no suggestion. Employees see the batches without prices.

**Why.** The owner asked for "the base version of systems that we planned in the future development plans". `docs/roadmap.md`: "stock expires on the shelf and is thrown away. Idea: warn before expiry and suggest a price cut to sell it in time."

**Where.** `apps/api/src/market/markdown.ts`, `apps/api/src/market/sales-pace.ts`, `GET /market/stock/expiring` (`price`, `sale`, `markdown`), `PriceCut` in `apps/market-web/src/components/near-expiry.tsx`, the AI tool `expiring_stock`.
