-- Decided 2026-12-15: a stock take that asks for more than is on hand records the
-- uncovered units here and does not drive a lot below 0. Null on older rows and when
-- the take was fully covered. Additive only: no backfill, no drops, no renames.
-- A partial index keeps the "needs a count" lookup to the short rows.

ALTER TABLE "stock_movements" ADD COLUMN "short_quantity" INTEGER;

CREATE INDEX "stock_movements_organization_id_product_id_short_idx"
  ON "stock_movements" ("organization_id", "product_id", "created_at")
  WHERE "short_quantity" > 0;
