-- Decided 2026-12-29 (owner, issue 166): a Manual supplier has its own categories (as in that
-- supplier's catalog), and each item on its list can be in one. They are apart from the store's own
-- product categories (product_types). Additive: one new table and one empty column.

CREATE TABLE "custom_supplier_categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_supplier_categories_pkey" PRIMARY KEY ("id")
);

-- With the supplier in the key, an item can only be in a category of its own supplier.
CREATE UNIQUE INDEX "custom_supplier_categories_id_supplier_id_organization_id_key" ON "custom_supplier_categories"("id", "supplier_id", "organization_id");
CREATE INDEX "custom_supplier_categories_organization_id_supplier_id_idx" ON "custom_supplier_categories"("organization_id", "supplier_id");
-- Two working categories of one supplier never share a name.
CREATE UNIQUE INDEX "custom_supplier_categories_working_name_key" ON "custom_supplier_categories"("supplier_id", lower("name")) WHERE "archived_at" IS NULL;

ALTER TABLE "custom_supplier_categories" ADD CONSTRAINT "custom_supplier_categories_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_categories" ADD CONSTRAINT "custom_supplier_categories_supplier_id_organization_id_fkey" FOREIGN KEY ("supplier_id", "organization_id") REFERENCES "custom_suppliers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "custom_supplier_items" ADD COLUMN "category_id" UUID;
ALTER TABLE "custom_supplier_items" ADD CONSTRAINT "custom_supplier_items_category_fkey" FOREIGN KEY ("category_id", "supplier_id", "organization_id") REFERENCES "custom_supplier_categories"("id", "supplier_id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1).
ALTER TABLE "custom_supplier_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "custom_supplier_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "custom_supplier_categories" USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_supplier_categories" TO manorg_app;
  END IF;
END $$;
