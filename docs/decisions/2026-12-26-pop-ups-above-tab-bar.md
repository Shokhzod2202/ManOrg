# Pop-ups are drawn above the tab bar (owner, 2026-12-26)

**Decision.** In the store and distributor app, every pop-up that covers the page is drawn on the page body, not inside the page's scroller. Its buttons are always visible above the bottom tab bar and the iPhone home indicator.

**Why.** On an iPhone the owner opened "Make … a Manual supplier?" and saw no buttons: iOS draws the scroller as its own layer, so the tab bar covered Make Manual supplier and Cancel. The same fault could hide the answers to Complete the Delivery, Leave this order, Discard this order, Disconnect, Write off and the Telegram offer. The same day they found the same fault on "Make … public?".

**Where.** `apps/market-web/src/components/on-body.tsx`, used by the confirm dialog, order form, order process, truck, Telegram offer and barcode camera. Guarded by `apps/market-web/e2e/pop-ups-above-tab-bar.pw.ts` and `apps/market-web/src/lib/critical-flows.test.ts`.
