-- Decided 2026-12-11 (owner): one Telegram chat may be linked to more than one Haydar account on
-- the store bot (for example a person's client account and their store admin account), so
-- connecting one no longer disconnects the other. Each account still has at most one chat.
-- Only the uniqueness of chat_id goes; no column, table or row is removed. Additive otherwise.

DROP INDEX "telegram_store_links_chat_id_key";
CREATE INDEX "telegram_store_links_chat_id_idx" ON "telegram_store_links"("chat_id");
