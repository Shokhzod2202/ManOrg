-- Decided 2026-12-08 (owner): how a store may order a product: by the box only, by the item
-- (pack) only, or both. Default by the box. It applies only when the product has a box size
-- (case_quantity); without one, a product is ordered by the item. Quantities and prices stay
-- per item. Additive only: a new column with a default.
ALTER TABLE "products" ADD COLUMN "sell_unit" TEXT NOT NULL DEFAULT 'box';
ALTER TABLE "products" ADD CONSTRAINT "products_sell_unit_check" CHECK ("sell_unit" IN ('box', 'item', 'both'));
