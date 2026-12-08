-- Decided 2026-12-09 (owner): what the store paid for one item, kept on each receipt, so a sale's
-- profit is its price without VAT minus what was paid. Additive only; empty for older rows.
ALTER TABLE "stock_movements" ADD COLUMN "unit_cost" INTEGER;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_unit_cost_check" CHECK ("unit_cost" IS NULL OR "unit_cost" >= 0);
