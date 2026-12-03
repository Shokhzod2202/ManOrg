-- Decided 2026-12-03: instructions written with a free-text Telegram order. Adds only.
ALTER TABLE "telegram_order_drafts" ADD COLUMN "note" TEXT;
