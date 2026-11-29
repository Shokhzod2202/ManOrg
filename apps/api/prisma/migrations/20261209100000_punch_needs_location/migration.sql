-- Decided 2026-11-29: Start shift only near the bakery. On for organizations that already saved a
-- bakery location; admins switch it off in Settings.
ALTER TABLE "organizations" ADD COLUMN "punch_needs_location" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "organizations" NO FORCE ROW LEVEL SECURITY;
UPDATE "organizations" SET "punch_needs_location" = true
WHERE "latitude" IS NOT NULL AND "longitude" IS NOT NULL;
ALTER TABLE "organizations" FORCE ROW LEVEL SECURITY;
