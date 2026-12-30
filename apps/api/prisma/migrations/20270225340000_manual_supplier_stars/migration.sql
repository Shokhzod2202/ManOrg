-- Decided 2026-12-29 (owner, issue 167): items of a Manual supplier can be starred, as a connected
-- supplier's products can. Additive.
ALTER TABLE "custom_supplier_items" ADD COLUMN "starred" BOOLEAN NOT NULL DEFAULT false;
