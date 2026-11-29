-- Decided 2026-11-29: contractors' order changes can be accepted automatically.
ALTER TABLE "organizations" ADD COLUMN "order_changes_auto_accept" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "order_change_items" ADD COLUMN "auto_accepted" BOOLEAN NOT NULL DEFAULT false;
