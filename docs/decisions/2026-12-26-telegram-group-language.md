# Each supplier's Telegram group has its own language (owner, 2026-12-26)

**Decision.** For every Telegram group or topic connected with a Manual supplier, the store chooses
the language of the messages posted there: English, Korean, Uzbek or Russian. It is chosen before
connecting, so the bot's first message is already in that language, and changed at any time on the
supplier's page. It covers new, changed and cancelled orders, the "Open the order" button and the
order page behind it. The next group starts with the language of this supplier's last group, shown
and changeable. Product names and notes stay as the store typed them. Posts already sent are not
rewritten and the chat is not told about the change. Changing it needs the same right as connecting
(`market.customSuppliers.manage`) and is audited with the old and new language.

The order page opens in the group's language only when the reader has not chosen a language in that
browser; the link's language is not saved there, so changing the group's language later works.

**Why.** The owner asked: "Some distributors are russian some distributors are uzbek, some are
korean. So when automated, I want to select and change the language of the connection for each
connected group for each supplier." Until now a group silently got the language of the admin who
connected it, and it could not be changed.

**Where.** Migration `20270225110000_telegram_code_locale` (adds an empty `locale` column to
`telegram_chat_codes`; `telegram_chat_links.locale` existed). `PATCH
/market/custom-suppliers/{id}/telegram/{linkId}` and `locale` on `.../telegram/codes`.
`apps/api/src/telegram/telegram-groups.service.ts` (`updateSupplierChat`, `createSupplierCode`,
`connect`), `supplier-order-posts.ts`. `apps/market-web/src/components/supplier-telegram.tsx`,
`src/lib/i18n.tsx` (`?lang=`). Tests: `apps/api/test/api/market/supplier-telegram.test.ts`,
`apps/market-web/e2e/supplier-telegram.pw.ts`.
