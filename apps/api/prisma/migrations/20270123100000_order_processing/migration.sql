-- Decided 2026-12-10 (owner): a distributor processes each order on its own page. Additive only.

-- When someone started processing the order (it leaves New orders for Open orders), the expected
-- delivery time for this order (HH:MM, the seller's time zone; empty uses the store's usual
-- time), and who drives and loads it.
ALTER TABLE "orders" ADD COLUMN "processing_at" TIMESTAMPTZ(3);
ALTER TABLE "orders" ADD COLUMN "processing_by" UUID;
ALTER TABLE "orders" ADD COLUMN "expected_time" TEXT;
ALTER TABLE "orders" ADD COLUMN "driver_id" UUID;
ALTER TABLE "orders" ADD COLUMN "loader_id" UUID;
ALTER TABLE "orders" ADD CONSTRAINT "orders_expected_time_check" CHECK ("expected_time" IS NULL OR "expected_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- What a person does at work here (driver, loader, picker), for choosing who handles an order.
ALTER TABLE "memberships" ADD COLUMN "work_roles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
