-- Decided 2026-12-15: the Near expiry list and the daily count use this many days
-- ahead. Null means 7 (applied in the app, not as a backfill). Lots already expired
-- stay on the list. Additive only: a new nullable column, no backfill, no drops.

ALTER TABLE "organizations" ADD COLUMN "near_expiry_days" INTEGER;
