-- Decided 2026-12-29 (owner): a store can say it no longer sells a product. It leaves the stock lists
-- until the store sells it again. Empty for every product now: all stay as they are. Additive.
ALTER TABLE "products" ADD COLUMN "selling_stopped_at" TIMESTAMPTZ(3);
