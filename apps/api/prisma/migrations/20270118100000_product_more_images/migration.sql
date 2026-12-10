-- Decided 2026-12-10 (owner): a product can have more pictures. The first picture stays in
-- image_url (the one the catalog shows); the others are opened from it. Additive only.
ALTER TABLE "products" ADD COLUMN "more_image_keys" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
