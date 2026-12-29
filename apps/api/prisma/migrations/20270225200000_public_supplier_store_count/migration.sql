-- Decided 2026-12-29 (owner): Find suppliers lists every public supplier, the ones with the most
-- products first, then the ones most stores use. This counts the other stores that added a public
-- Manual supplier (once each). Their copies are private rows, so the count is kept here.
ALTER TABLE "custom_suppliers" ADD COLUMN "added_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "custom_suppliers" NO FORCE ROW LEVEL SECURITY;
UPDATE "custom_suppliers" s SET "added_count" = c.stores
FROM (
  SELECT "copied_from_id" AS id, count(DISTINCT "organization_id")::int AS stores
  FROM "custom_suppliers" WHERE "copied_from_id" IS NOT NULL GROUP BY 1
) c
WHERE s."id" = c.id;
ALTER TABLE "custom_suppliers" FORCE ROW LEVEL SECURITY;
