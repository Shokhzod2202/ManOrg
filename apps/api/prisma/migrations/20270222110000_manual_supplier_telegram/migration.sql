-- Decided 2026-12-22 (owner): a store connects a Telegram group or topic with one of its Manual
-- suppliers, and the store bot posts that supplier's orders there. Additive only.
ALTER TABLE "telegram_chat_codes" ADD COLUMN "custom_supplier_id" UUID;
ALTER TABLE "telegram_chat_links" ADD COLUMN "custom_supplier_id" UUID;
CREATE INDEX "telegram_chat_links_organization_id_custom_supplier_id_idx"
  ON "telegram_chat_links" ("organization_id", "custom_supplier_id");
