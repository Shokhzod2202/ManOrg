-- Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md CAT-1 to CAT-10): a
-- distributor shares its catalog as a public link; anyone can look, and a store signs in to order.
-- Additive: two new tables and two new nullable columns.
CREATE TABLE "catalog_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "show_prices" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "last_used_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "catalog_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "catalog_links_token_key" ON "catalog_links" ("token");
CREATE INDEX "catalog_links_organization_id_idx" ON "catalog_links" ("organization_id");
ALTER TABLE "catalog_links" ADD CONSTRAINT "catalog_links_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_links" ADD CONSTRAINT "catalog_links_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "catalog_link_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "store_org_id" UUID,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "catalog_link_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "catalog_link_events_kind_check" CHECK ("kind" IN ('view', 'request', 'order'))
);
CREATE INDEX "catalog_link_events_organization_id_at_idx"
  ON "catalog_link_events" ("organization_id", "at");
ALTER TABLE "catalog_link_events" ADD CONSTRAINT "catalog_link_events_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "catalog_link_events" ADD CONSTRAINT "catalog_link_events_link_id_fkey"
  FOREIGN KEY ("link_id") REFERENCES "catalog_links"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Where a store's request came from (directory, catalog_link, invite); empty for older ones.
ALTER TABLE "contractor_links" ADD COLUMN "source" TEXT;
-- A saved order made from a catalog link (catalog_link); empty for the store's own.
ALTER TABLE "order_drafts" ADD COLUMN "source" TEXT;

ALTER TABLE "catalog_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "catalog_links" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "catalog_links"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE "catalog_link_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "catalog_link_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "catalog_link_events"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "catalog_links" TO manorg_app;
    REVOKE DELETE ON "catalog_links" FROM manorg_app;
    GRANT SELECT, INSERT ON "catalog_link_events" TO manorg_app;
    REVOKE UPDATE, DELETE ON "catalog_link_events" FROM manorg_app;
  END IF;
END $$;
