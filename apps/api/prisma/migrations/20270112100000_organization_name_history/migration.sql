-- Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md ORG-2): owners and admins
-- rename their organization under Organization management; earlier names are kept here with who
-- changed them and when. Additive: a new table, append-only.
CREATE TABLE "organization_name_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "old_name" TEXT NOT NULL,
    "new_name" TEXT NOT NULL,
    "changed_by" UUID NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "organization_name_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "organization_name_history_organization_id_changed_at_idx"
  ON "organization_name_history" ("organization_id", "changed_at");
ALTER TABLE "organization_name_history" ADD CONSTRAINT "organization_name_history_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organization_name_history" ADD CONSTRAINT "organization_name_history_changed_by_fkey"
  FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "organization_name_history" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "organization_name_history" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "organization_name_history"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT ON "organization_name_history" TO manorg_app;
    REVOKE UPDATE, DELETE ON "organization_name_history" FROM manorg_app;
  END IF;
END $$;
