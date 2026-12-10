-- Decided 2026-12-10 (owner): every organization can upload a logo; clients see the store's logo at
-- the top of the client app and stores see their suppliers' logos in a round cutout. Additive.
ALTER TABLE "organizations" ADD COLUMN "logo_key" TEXT;
