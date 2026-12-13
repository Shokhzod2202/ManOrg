-- Decided 2026-12-13 (owner): custom suppliers. A store keeps its own private supplier (e.g. a big
-- wholesaler that will never open a Haydar account) and the list of its own items it buys there.
-- Purely additive: two new tables, owned by the store (organization_id), with the usual tenant
-- row-level security, so no other organization ever reads them.

CREATE TABLE "custom_suppliers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "note" TEXT,
    "merged_into_org_id" UUID,
    "created_by" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_suppliers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "custom_supplier_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "image_key" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'box',
    "units_per_box" INTEGER NOT NULL DEFAULT 1,
    "price" INTEGER,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_supplier_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "custom_suppliers_id_organization_id_key" ON "custom_suppliers"("id", "organization_id");
CREATE INDEX "custom_suppliers_organization_id_archived_at_idx" ON "custom_suppliers"("organization_id", "archived_at");
CREATE UNIQUE INDEX "custom_supplier_items_id_organization_id_key" ON "custom_supplier_items"("id", "organization_id");
CREATE INDEX "custom_supplier_items_organization_id_supplier_id_idx" ON "custom_supplier_items"("organization_id", "supplier_id");

ALTER TABLE "custom_suppliers" ADD CONSTRAINT "custom_suppliers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_items" ADD CONSTRAINT "custom_supplier_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_items" ADD CONSTRAINT "custom_supplier_items_supplier_id_organization_id_fkey" FOREIGN KEY ("supplier_id", "organization_id") REFERENCES "custom_suppliers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_items" ADD CONSTRAINT "custom_supplier_items_product_id_organization_id_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "custom_supplier_items" ADD CONSTRAINT "custom_supplier_items_unit_check" CHECK ("unit" IN ('box', 'piece'));
ALTER TABLE "custom_supplier_items" ADD CONSTRAINT "custom_supplier_items_units_per_box_positive" CHECK ("units_per_box" > 0);
ALTER TABLE "custom_supplier_items" ADD CONSTRAINT "custom_supplier_items_price_not_negative" CHECK ("price" IS NULL OR "price" >= 0);

-- Row-level security (CLAUDE.md rule 1).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['custom_suppliers', 'custom_supplier_items'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())',
      t);
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_suppliers", "custom_supplier_items" TO manorg_app;
  END IF;
END $$;
