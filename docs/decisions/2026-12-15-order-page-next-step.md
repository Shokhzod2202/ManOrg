# The order processing page leads with the next step (owner, 2026-12-15)

**Decision.** A distributor's order page shows where the order is (Placed, Processing, Confirmed,
Delivered; done steps ticked), the product, piece and box counts, and one big button for the next
step: Start processing, then Check and confirm, then Complete the Delivery. Pick list, Invoice,
Record delivery (and Check and confirm before processing starts) sit under it as equal tiles. The
products show code, amount and boxes; Pick list turns them into a tick list with "2 of 7 picked" and
a bar, ticks kept on that phone only. Check and confirm and Record delivery use − / + steppers and
mark changed amounts; the expected time has a one-tap usual time; driver and loader sit side by
side. No API change.

**Why.** Equal small chips left staff working out what to do next, and nothing tracked picking.
Progress shown is only real progress (goal gradient, honest).

**Where.** `apps/market-web/src/components/order-detail.tsx`, `apps/market-web/src/components/order-process.tsx`, `apps/market-web/src/app/globals.css`, `apps/market-web/src/components/order-detail.test.tsx`
