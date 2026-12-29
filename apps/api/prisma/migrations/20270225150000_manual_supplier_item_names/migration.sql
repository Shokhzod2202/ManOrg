-- Decided 2026-12-29 (owner, issue 164): the supplier's own name for an item on a store's Manual
-- supplier list. Empty means the store's own product name is used, as before. Additive.
ALTER TABLE "custom_supplier_items" ADD COLUMN "supplier_name" TEXT;
