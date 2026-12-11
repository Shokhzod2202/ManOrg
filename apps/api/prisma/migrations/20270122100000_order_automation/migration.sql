-- Decided 2026-12-10 (owner): order automation for distributors and their stores. Additive only.

-- A distributor confirms a trusted store's orders at once, up to a value (null: any value);
-- and the delivery day a store was last asked to order, so it is asked once per day.
ALTER TABLE "contractor_links" ADD COLUMN "auto_confirm" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "contractor_links" ADD COLUMN "auto_confirm_max" INTEGER;
ALTER TABLE "contractor_links" ADD COLUMN "order_prompted_for" DATE;
ALTER TABLE "contractor_links" ADD CONSTRAINT "contractor_links_auto_confirm_max_check" CHECK ("auto_confirm_max" IS NULL OR "auto_confirm_max" >= 0);

-- When a distributor asks its stores to order (on the last day to order, at this time).
CREATE TABLE "order_prompt_settings" (
    "organization_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "time" TEXT NOT NULL DEFAULT '09:00',
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_prompt_settings_pkey" PRIMARY KEY ("organization_id"),
    CONSTRAINT "order_prompt_settings_time_check" CHECK ("time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
ALTER TABLE "order_prompt_settings" ADD CONSTRAINT "order_prompt_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A store's repeating order from one supplier: made into a draft to confirm, never placed.
CREATE TABLE "standing_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "supplier_org_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "weekdays" SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[],
    "lines" JSONB NOT NULL DEFAULT '[]',
    "last_drafted_for" DATE,
    "created_by" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "standing_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "standing_orders_org_supplier_key" ON "standing_orders" ("organization_id", "supplier_org_id");
ALTER TABLE "standing_orders" ADD CONSTRAINT "standing_orders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "standing_orders" ADD CONSTRAINT "standing_orders_supplier_org_id_fkey" FOREIGN KEY ("supplier_org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "order_prompt_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_prompt_settings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "order_prompt_settings"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());
ALTER TABLE "standing_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "standing_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "standing_orders"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "order_prompt_settings" TO manorg_app;
    GRANT SELECT, INSERT, UPDATE ON "standing_orders" TO manorg_app;
  END IF;
END $$;
