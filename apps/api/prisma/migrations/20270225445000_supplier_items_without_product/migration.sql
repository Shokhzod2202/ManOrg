-- Decided 2026-12-30 (owner, issue 209): an item on a Manual supplier's list stands on its own. It is
-- linked to a product of the store only when that product exists. Additive: two columns stop being
-- required and new ones are added; no saved row changes.

ALTER TABLE "custom_supplier_items" ALTER COLUMN "product_id" DROP NOT NULL;
ALTER TABLE "custom_supplier_order_lines" ALTER COLUMN "product_id" DROP NOT NULL;

-- The supplier's own barcodes [{ "barcode", "unitsPerScan" }] and product code.
ALTER TABLE "custom_supplier_items" ADD COLUMN "barcodes" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "custom_supplier_items" ADD COLUMN "product_code" TEXT;
CREATE INDEX "custom_supplier_items_barcodes_idx" ON "custom_supplier_items" USING GIN ("barcodes" jsonb_path_ops);

-- When the store's POS sync first said it has this product.
ALTER TABLE "products" ADD COLUMN "pos_registered_at" TIMESTAMPTZ(3);
-- Set with deleted_at by the opt-in clean-up: it was only on a supplier's list, never in stock.
ALTER TABLE "products" ADD COLUMN "supplier_only_at" TIMESTAMPTZ(3);

-- The POS the store's stock comes from, such as "UP Solution"; empty when there is none.
ALTER TABLE "organizations" ADD COLUMN "pos_name" TEXT;
