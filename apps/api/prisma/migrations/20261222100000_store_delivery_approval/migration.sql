-- Decided 2026-12-07 (owner): a bakery or distributor chooses, per store, whether the store
-- approves each delivery. Off (the default): a completed delivery is confirmed at once. On: it
-- waits for the store's Approve, as before (DEL-5). Adds only; existing deliveries are untouched.

-- AlterTable
ALTER TABLE "contractor_links" ADD COLUMN     "store_approval" BOOLEAN NOT NULL DEFAULT false;
