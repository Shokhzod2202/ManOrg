-- Decided 2026-11-29: places ingredients are bought, with colours; several per ingredient.
-- AlterTable
ALTER TABLE "ingredients" ADD COLUMN     "source_ids" UUID[] DEFAULT ARRAY[]::UUID[];

-- CreateTable
CREATE TABLE "ingredient_sources" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingredient_sources_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ingredient_sources_organization_id_idx" ON "ingredient_sources"("organization_id");

-- AddForeignKey
ALTER TABLE "ingredient_sources" ADD CONSTRAINT "ingredient_sources_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: each organization's existing "where it is bought" texts become places, linked to
-- their ingredients. The text column stays as it is.
ALTER TABLE "ingredients" NO FORCE ROW LEVEL SECURITY;
INSERT INTO "ingredient_sources" ("organization_id", "name", "color")
SELECT "organization_id", "name",
  (ARRAY['#2563eb','#16a34a','#ea580c','#9333ea','#0d9488','#dc2626','#ca8a04','#db2777'])[
    1 + ((ROW_NUMBER() OVER (PARTITION BY "organization_id" ORDER BY "name") - 1) % 8)::int]
FROM (
  SELECT DISTINCT "organization_id", btrim("source") AS "name"
  FROM "ingredients"
  WHERE btrim("source") <> ''
) AS s;
UPDATE "ingredients" i
SET "source_ids" = ARRAY[s."id"]
FROM "ingredient_sources" s
WHERE s."organization_id" = i."organization_id" AND s."name" = btrim(i."source");
ALTER TABLE "ingredients" FORCE ROW LEVEL SECURITY;

ALTER TABLE "ingredient_sources" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ingredient_sources" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ingredient_sources"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "ingredient_sources" TO manorg_app;
  END IF;
END $$;
