-- Decided 2026-12-03: "Remind again" on an ingredient order tells the admins once more; the last
-- reminder and how many were sent are kept on the order. Adds only.
ALTER TABLE "ingredient_orders" ADD COLUMN "reminded_at" TIMESTAMPTZ(3);
ALTER TABLE "ingredient_orders" ADD COLUMN "remind_count" INTEGER NOT NULL DEFAULT 0;
