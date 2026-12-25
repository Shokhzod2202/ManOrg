-- Decided 2026-12-26 (owner): the language of a connected Telegram group is chosen, not copied from
-- the admin who connects it. The code carries the choice; empty keeps the old behaviour.
-- telegram_chat_links.locale exists already. Only adds.
ALTER TABLE "telegram_chat_codes" ADD COLUMN "locale" TEXT;
