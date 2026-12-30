-- Decided 2026-12-29 (owner, issue 167): the supplier that looks after a store's list says which of
-- its own products an item is. Items with the same barcode need no row. Additive: one new table.

CREATE TABLE "shared_item_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    -- The supplier, whose products these are.
    "organization_id" UUID NOT NULL,
    "custom_supplier_item_id" UUID NOT NULL,
    -- Null: the supplier said the barcode or the guess was wrong.
    "product_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_item_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "shared_item_links_organization_id_custom_supplier_item_id_key" ON "shared_item_links"("organization_id", "custom_supplier_item_id");

ALTER TABLE "shared_item_links" ADD CONSTRAINT "shared_item_links_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shared_item_links" ADD CONSTRAINT "shared_item_links_custom_supplier_item_id_fkey" FOREIGN KEY ("custom_supplier_item_id") REFERENCES "custom_supplier_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shared_item_links" ADD CONSTRAINT "shared_item_links_product_fkey" FOREIGN KEY ("product_id", "organization_id") REFERENCES "products"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1): the supplier's own rows; the store never reads them.
ALTER TABLE "shared_item_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shared_item_links" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "shared_item_links" USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "shared_item_links" TO manorg_app;
  END IF;
END $$;
