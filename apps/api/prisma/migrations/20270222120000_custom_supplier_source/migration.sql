-- Decided 2026-12-22 (owner): a store turns a connected supplier into a Manual supplier. The new
-- Manual supplier remembers which Haydar supplier it was made from. Additive only.
ALTER TABLE "custom_suppliers" ADD COLUMN "source_org_id" UUID;
