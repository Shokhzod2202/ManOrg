-- Decided 2026-12-08 (owner): how many packs one case or box holds (12 for 12 × 630 g).
-- Additive only: a new optional column; prices stay per pack.
ALTER TABLE "products" ADD COLUMN "case_quantity" INTEGER;
ALTER TABLE "products" ADD CONSTRAINT "products_case_quantity_check" CHECK ("case_quantity" IS NULL OR "case_quantity" BETWEEN 1 AND 10000);
