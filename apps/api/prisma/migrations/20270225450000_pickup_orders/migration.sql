-- Roadmap "Pre-order and pickup": a client orders ahead in HayPay and pays when picking up.
-- Off until the store turns it on. Additive.
ALTER TABLE "checkout_settings" ADD COLUMN "pickup_enabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "pickup_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'placed',
    "pickup_at" TIMESTAMPTZ(3) NOT NULL,
    "note" TEXT,
    "total" INTEGER NOT NULL,
    "answered_by" UUID,
    "answered_at" TIMESTAMPTZ(3),
    "decline_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pickup_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pickup_orders_status_check"
      CHECK (status IN ('placed', 'ready', 'collected', 'declined', 'cancelled'))
);
CREATE INDEX "pickup_orders_organization_id_status_pickup_at_idx"
  ON "pickup_orders"("organization_id", "status", "pickup_at");
CREATE INDEX "pickup_orders_user_id_idx" ON "pickup_orders"("user_id");
ALTER TABLE "pickup_orders" ADD CONSTRAINT "pickup_orders_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "pickup_order_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "pickup_order_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,
    CONSTRAINT "pickup_order_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pickup_order_lines_quantity_check" CHECK (quantity > 0)
);
CREATE INDEX "pickup_order_lines_pickup_order_id_idx" ON "pickup_order_lines"("pickup_order_id");
CREATE INDEX "pickup_order_lines_organization_id_idx" ON "pickup_order_lines"("organization_id");
ALTER TABLE "pickup_order_lines" ADD CONSTRAINT "pickup_order_lines_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pickup_order_lines" ADD CONSTRAINT "pickup_order_lines_pickup_order_id_fkey"
  FOREIGN KEY ("pickup_order_id") REFERENCES "pickup_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pickup_order_lines" ADD CONSTRAINT "pickup_order_lines_product_id_fkey"
  FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The store sees its own orders; the client sees theirs.
ALTER TABLE "pickup_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pickup_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY store_or_client ON "pickup_orders"
  USING (organization_id = app_current_org() OR user_id = app_current_user())
  WITH CHECK (organization_id = app_current_org() OR user_id = app_current_user());
ALTER TABLE "pickup_order_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pickup_order_lines" FORCE ROW LEVEL SECURITY;
CREATE POLICY store_or_client ON "pickup_order_lines"
  USING (organization_id = app_current_org() OR user_id = app_current_user())
  WITH CHECK (organization_id = app_current_org() OR user_id = app_current_user());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "pickup_orders" TO manorg_app;
    REVOKE DELETE ON "pickup_orders" FROM manorg_app;
    GRANT SELECT, INSERT ON "pickup_order_lines" TO manorg_app;
    REVOKE UPDATE, DELETE ON "pickup_order_lines" FROM manorg_app;
  END IF;
END $$;
