-- Decided 2026-12-29 (owner, issue 167): a store gives the real supplier access to its Manual
-- supplier's page. Nothing moves and nothing is deleted: this row is only the permission. Additive:
-- one new table.

CREATE TABLE "custom_supplier_access" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "custom_supplier_id" UUID NOT NULL,
    "supplier_org_id" UUID NOT NULL,
    -- 'offered', 'active', 'declined' or 'ended'.
    "status" TEXT NOT NULL DEFAULT 'offered',
    "offered_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "ended_by" UUID,
    -- Which side ended it.
    "ended_by_org_id" UUID,
    "ended_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_supplier_access_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "custom_supplier_access_status_check" CHECK ("status" IN ('offered', 'active', 'declined', 'ended'))
);

CREATE UNIQUE INDEX "custom_supplier_access_id_organization_id_key" ON "custom_supplier_access"("id", "organization_id");
CREATE INDEX "custom_supplier_access_supplier_org_id_status_idx" ON "custom_supplier_access"("supplier_org_id", "status");
-- One supplier looks after a page at a time.
CREATE UNIQUE INDEX "custom_supplier_access_open_key" ON "custom_supplier_access"("custom_supplier_id") WHERE "status" IN ('offered', 'active');

ALTER TABLE "custom_supplier_access" ADD CONSTRAINT "custom_supplier_access_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_access" ADD CONSTRAINT "custom_supplier_access_supplier_org_id_fkey" FOREIGN KEY ("supplier_org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_access" ADD CONSTRAINT "custom_supplier_access_custom_supplier_fkey" FOREIGN KEY ("custom_supplier_id", "organization_id") REFERENCES "custom_suppliers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1). Both sides read the row; only the store makes one. The
-- supplier's own items, orders and money stay behind the store's own policies.
ALTER TABLE "custom_supplier_access" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "custom_supplier_access" FORCE ROW LEVEL SECURITY;
CREATE POLICY access_read ON "custom_supplier_access" FOR SELECT
  USING (organization_id = app_current_org() OR supplier_org_id = app_current_org());
CREATE POLICY access_offer ON "custom_supplier_access" FOR INSERT
  WITH CHECK (organization_id = app_current_org());
CREATE POLICY access_change ON "custom_supplier_access" FOR UPDATE
  USING (organization_id = app_current_org() OR supplier_org_id = app_current_org())
  WITH CHECK (organization_id = app_current_org() OR supplier_org_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "custom_supplier_access" TO manorg_app;
  END IF;
END $$;
