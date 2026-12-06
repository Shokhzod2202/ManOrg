-- Store plan (decided 2026-12-06, docs/store/DECISIONS.md): when a distributor accepts a store it
-- sets the delivery days, the order cut-off and a minimum order for that store; the distributor
-- confirms each order, with a note when it changed quantities. Adds only.

-- AlterTable
ALTER TABLE "contractor_links" ADD COLUMN     "delivery_weekdays" SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[],
ADD COLUMN     "cutoff_days_before" SMALLINT NOT NULL DEFAULT 1,
ADD COLUMN     "cutoff_time" TEXT,
ADD COLUMN     "min_order_value" INTEGER;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "confirmed_at" TIMESTAMPTZ(3),
ADD COLUMN     "confirmed_by" UUID,
ADD COLUMN     "seller_note" TEXT;

ALTER TABLE "contractor_links" ADD CONSTRAINT "contractor_links_cutoff_days_before_check" CHECK ("cutoff_days_before" BETWEEN 0 AND 14);
ALTER TABLE "contractor_links" ADD CONSTRAINT "contractor_links_min_order_value_check" CHECK ("min_order_value" IS NULL OR "min_order_value" >= 0);
