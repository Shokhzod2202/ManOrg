# The store and distributor tab bar sits as low as the Bakery's (owner, 2026-12-27)

**Decision.** In the iPhone home-screen app, the bottom tab bar of the store and distributor app sits 10px above the screen edge, as the Bakery app's does. It was 44px. The bar itself (66px, its tabs and the raised Scan button) is unchanged. Whatever sits on the bar comes down with it: Place order, the order pill, the chat field. Pop-ups still clear the iPhone home line. Classic, whose bar touches the edge, Android and browsers stay as they were.

**Why.** The owner likes how the Bakery (Producer) bar looks and found the store and distributor bar raised too much. Measured on the owner's own screenshots: 10px in the Bakery app, 44px in the store app. The store app added the iPhone's 34px home-line area under the bar; the Bakery app does not. This replaces the inset under the floating bar decided on 2026-12-15 for that one case. The tab labels still clear the home line.

**Where.** `--tab-safe` in `apps/market-web/src/app/globals.css`. Guarded by `apps/market-web/e2e/safe-area.pw.ts` and `apps/market-web/src/lib/safe-area.test.ts`.
