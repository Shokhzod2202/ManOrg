-- Decided 2026-12-13 (owner): each order to a store's own supplier gets a link the supplier opens
-- without signing in, to change quantities, mark items out of stock and add prices. Purely
-- additive: new nullable columns, one column with a default, a unique index and CHECKs.

ALTER TABLE "custom_supplier_orders" ADD COLUMN "share_token" TEXT;
ALTER TABLE "custom_supplier_orders" ADD COLUMN "supplier_updated_at" TIMESTAMPTZ(3);
ALTER TABLE "custom_supplier_orders" ADD COLUMN "supplier_note" TEXT;

ALTER TABLE "custom_supplier_order_lines" ADD COLUMN "supplier_quantity" INTEGER;
ALTER TABLE "custom_supplier_order_lines" ADD COLUMN "out_of_stock" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "custom_supplier_order_lines" ADD COLUMN "supplier_price" INTEGER;

CREATE UNIQUE INDEX "custom_supplier_orders_share_token_key" ON "custom_supplier_orders"("share_token");

ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_supplier_quantity_check" CHECK ("supplier_quantity" IS NULL OR "supplier_quantity" >= 0);
ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_supplier_price_check" CHECK ("supplier_price" IS NULL OR "supplier_price" >= 0);
