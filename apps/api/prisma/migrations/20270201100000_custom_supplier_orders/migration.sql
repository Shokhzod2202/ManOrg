-- Decided 2026-12-13 (owner): a store orders from its own custom suppliers, picks the goods up on
-- a chosen day and keeps an invoice of each order. Purely additive: two new tables owned by the
-- store (organization_id), with the usual tenant row-level security.

CREATE TABLE "custom_supplier_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "pickup_on" DATE NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'placed',
    "created_by" UUID NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_supplier_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "custom_supplier_order_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "units_per_box" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "price" INTEGER,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "custom_supplier_order_lines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "custom_supplier_orders_id_organization_id_key" ON "custom_supplier_orders"("id", "organization_id");
CREATE UNIQUE INDEX "custom_supplier_orders_organization_id_supplier_id_number_key" ON "custom_supplier_orders"("organization_id", "supplier_id", "number");
CREATE INDEX "custom_supplier_orders_organization_id_supplier_id_created_at_idx" ON "custom_supplier_orders"("organization_id", "supplier_id", "created_at");
CREATE UNIQUE INDEX "custom_supplier_order_lines_id_organization_id_key" ON "custom_supplier_order_lines"("id", "organization_id");
CREATE INDEX "custom_supplier_order_lines_organization_id_order_id_idx" ON "custom_supplier_order_lines"("organization_id", "order_id");

ALTER TABLE "custom_supplier_orders" ADD CONSTRAINT "custom_supplier_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_orders" ADD CONSTRAINT "custom_supplier_orders_supplier_id_organization_id_fkey" FOREIGN KEY ("supplier_id", "organization_id") REFERENCES "custom_suppliers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_order_id_organization_id_fkey" FOREIGN KEY ("order_id", "organization_id") REFERENCES "custom_supplier_orders"("id", "organization_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_item_id_organization_id_fkey" FOREIGN KEY ("item_id", "organization_id") REFERENCES "custom_supplier_items"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "custom_supplier_orders" ADD CONSTRAINT "custom_supplier_orders_status_check" CHECK ("status" IN ('placed', 'cancelled', 'received'));
ALTER TABLE "custom_supplier_orders" ADD CONSTRAINT "custom_supplier_orders_number_positive" CHECK ("number" > 0);
ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_unit_check" CHECK ("unit" IN ('box', 'piece'));
ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_units_per_box_positive" CHECK ("units_per_box" > 0);
ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_quantity_positive" CHECK ("quantity" > 0);
ALTER TABLE "custom_supplier_order_lines" ADD CONSTRAINT "custom_supplier_order_lines_price_not_negative" CHECK ("price" IS NULL OR "price" >= 0);

-- Row-level security (CLAUDE.md rule 1).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['custom_supplier_orders', 'custom_supplier_order_lines'] LOOP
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
    GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_supplier_orders", "custom_supplier_order_lines" TO manorg_app;
  END IF;
END $$;
