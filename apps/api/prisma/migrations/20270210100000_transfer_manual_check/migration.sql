-- Decided 2026-12-16 (owner): with automatic bank SMS confirmation on, a client marks a transfer
-- sent with only the sender name. When the SMS does not confirm it, they add a screenshot and
-- ask the store to check by hand; this is when they asked. Additive only.
ALTER TABLE "client_purchases" ADD COLUMN "manual_check_at" TIMESTAMPTZ(3);
