-- Decided 2026-12-22 (owner): a store makes one of its Manual suppliers public, so another store
-- can find it by name and add its own copy. Additive only.
ALTER TABLE "custom_suppliers" ADD COLUMN "is_public" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "custom_suppliers" ADD COLUMN "public_at" TIMESTAMPTZ(3);
-- The public supplier this one was copied from (in another organization).
ALTER TABLE "custom_suppliers" ADD COLUMN "copied_from_id" UUID;
CREATE INDEX "custom_suppliers_public_idx" ON "custom_suppliers" ("name") WHERE "is_public" AND "archived_at" IS NULL;

-- Any signed-in organization may read a public, active Manual supplier (name, phone, note). Its
-- items are read only inside the owner's organization by the server. Writes stay tenant-only.
CREATE POLICY public_listing ON "custom_suppliers" FOR SELECT
  USING ("is_public" AND "archived_at" IS NULL AND app_current_org() IS NOT NULL);
