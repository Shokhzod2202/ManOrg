-- Decided 2026-12-29 (owner, issue 163): an item a Manual supplier sells by the box can also show and
-- take a price per piece, and be ordered by the piece. Existing items stay as they are. Additive.
ALTER TABLE "custom_supplier_items"
  ADD COLUMN "piece_price" INTEGER,
  ADD COLUMN "also_by_piece" BOOLEAN NOT NULL DEFAULT false;
