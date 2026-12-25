# Telegram offer: Not now always reachable, 7-day pause (owner, 2026-12-25)

**Decision.** In the client app (HayPay), the "Get updates in Telegram" pop-up on the Scan screen always shows a ✕ in its corner and a "Not now" button that is never covered. "Not now", ✕, the backdrop or Escape hide the offer on that device for 7 days, per person. The welcome screen's Telegram card uses the same 7-day pause.

**Why.** On iPhone the pop-up sat inside the page's scroller, which iOS draws as its own layer, so the bottom tab bar covered the sheet and its "Not now". The owner saw no way to say no. Before this change the pop-up paused for 3 days, and the welcome card hid for good.

**Where.** `apps/client-web/src/components/telegram.tsx` (the pop-up is drawn on the page body, 7-day snooze), `apps/client-web/src/app/client.css` (`.tg-pop-close`).
