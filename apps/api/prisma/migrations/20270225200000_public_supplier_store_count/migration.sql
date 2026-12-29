-- Decided 2026-12-29 (owner): Find suppliers lists every public supplier, the ones with the most
-- products first, then the ones most stores use. This counts the other stores that added a public
-- Manual supplier (once each). Their copies are private rows, so the count is kept here. Copies
-- made before this column are counted by `pnpm --filter @manorg/api supplier-stores:backfill`,
-- which the owner approves on its own; no existing row changes here.
ALTER TABLE "custom_suppliers" ADD COLUMN "added_count" INTEGER NOT NULL DEFAULT 0;
