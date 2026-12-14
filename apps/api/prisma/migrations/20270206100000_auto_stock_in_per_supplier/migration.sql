-- Decided 2026-12-13 (owner, issue #53): Auto Stock In is switched on per supplier. A delivery goes
-- into the store's stock by itself when the store-wide switch (organizations.auto_receive_deliveries,
-- kept as "Auto Stock In for all suppliers") is on, or that delivery's supplier switch is on.
-- Purely additive: one new table owned by the store (organization_id) with the usual tenant
-- row-level security, and one new column with a default. No existing column or row changes; every
-- supplier starts off (no row means off).

CREATE TABLE "store_supplier_auto_stock_in" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "supplier_org_id" UUID NOT NULL,
    "auto_stock_in" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "store_supplier_auto_stock_in_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "store_supplier_auto_stock_in_organization_id_supplier_org_id_key" ON "store_supplier_auto_stock_in"("organization_id", "supplier_org_id");

ALTER TABLE "store_supplier_auto_stock_in" ADD CONSTRAINT "store_supplier_auto_stock_in_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1).
ALTER TABLE "store_supplier_auto_stock_in" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "store_supplier_auto_stock_in" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "store_supplier_auto_stock_in" USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "store_supplier_auto_stock_in" TO manorg_app;
  END IF;
END $$;

-- A custom supplier's switch is stored and shown; its orders are still taken in by hand (#48).
ALTER TABLE "custom_suppliers" ADD COLUMN "auto_stock_in" BOOLEAN NOT NULL DEFAULT false;
