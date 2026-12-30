-- Decided 2026-12-30: shelf locations, which each shop turns on for itself. The shelf's label
-- (A1, A2, ...) of a product; empty: not on a shelf yet.
ALTER TABLE "organizations" ADD COLUMN "shelves_on" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN "shelf" TEXT;
