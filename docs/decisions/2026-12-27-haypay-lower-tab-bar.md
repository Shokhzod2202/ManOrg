# HayPay's tab bar sits as low as the store app's (owner, 2026-12-27)

**Decision.** In the iPhone home-screen app, HayPay's bottom tab bar sits 10px above the screen edge, as the Bakery, store and distributor bars do. It was 44px. The bar itself is unchanged. Whatever sits on the bar comes down with it: the total and Pay bars, the current-store button and the map's own buttons. Pop-ups still clear the iPhone home line. Android and browsers stay as they were.

**Why.** The owner asked for the store and distributor bar to be lowered (2026-12-27-lower-tab-bar.md) and then for the same in HayPay.

**Where.** `--tab-safe` in `apps/client-web/src/app/globals.css`, used there and in `client.css`. Guarded by `apps/market-web/src/lib/safe-area.test.ts`.
