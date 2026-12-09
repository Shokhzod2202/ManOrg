-- Decided 2026-12-09 (owner): a sale scanned from a scale label keeps the price printed on that
-- pack, so the sales report counts what was really charged. Additive only.
ALTER TABLE "stock_movements" ADD COLUMN "unit_price" INTEGER;
ALTER TABLE "stock_movements"
  ADD CONSTRAINT "stock_movements_unit_price_check" CHECK ("unit_price" IS NULL OR "unit_price" >= 0);
