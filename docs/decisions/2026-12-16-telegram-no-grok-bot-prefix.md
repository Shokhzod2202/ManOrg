# App Telegram messages do not start with Grok Bot (owner, 2026-12-16)

**Decision.** Messages the app sends through its Telegram bots do not start with `Grok Bot:`. That covers private notices from the bakery bot, @Haydar_store_bot and HayPay (near-expiry counts, expired lots, checkout, tasks and the rest), group and channel posts, album captions, and edits of those messages. The text, formatting, buttons, recipients and schedule stay as they are. `Grok Bot:` stays the mark of a message an assistant sends through the owner's own Telegram account. This app does not send those.

**Why.** Automatic store alerts from @Haydar_store_bot were opening with `Grok Bot:`, so they looked like messages from an assistant. That line belongs only on messages the assistant sends from the owner's account.

**Where.** `apps/api/src/telegram/telegram.client.ts`, `apps/api/src/telegram/telegram.text.ts`, `apps/api/src/telegram/telegram.service.ts`

**Supersedes.** The `Grok Bot:` line on the daily near-expiry notice in `2026-12-15-near-expiry-window-daily-count.md`, and the sentence "Every Telegram message the API sends starts with `Grok Bot:`" in `2026-12-15-haypay-client.md`.
