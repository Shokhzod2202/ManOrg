-- Decided 2026-12-29 (owner, issue 167): the store's own reminders about one supplier, Manual or
-- connected: to order on chosen weekdays, to pay on a day of the month if something is owed, and to
-- ask for last month's tax invoice if none was filed. Additive: one new table.

CREATE TABLE "supplier_reminders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "custom_supplier_id" UUID,
    "supplier_org_id" UUID,
    "time" TEXT NOT NULL DEFAULT '09:00',
    "order_on" BOOLEAN NOT NULL DEFAULT false,
    "order_weekdays" SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[],
    "order_sent_on" DATE,
    "pay_on" BOOLEAN NOT NULL DEFAULT false,
    "pay_day" SMALLINT NOT NULL DEFAULT 25,
    "pay_sent_on" DATE,
    "tax_on" BOOLEAN NOT NULL DEFAULT false,
    "tax_day" SMALLINT NOT NULL DEFAULT 5,
    "tax_sent_on" DATE,
    "updated_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_reminders_pkey" PRIMARY KEY ("id"),
    -- About a Manual supplier or a connected one, never both.
    CONSTRAINT "supplier_reminders_supplier_check" CHECK (num_nonnulls("custom_supplier_id", "supplier_org_id") = 1)
);

CREATE UNIQUE INDEX "supplier_reminders_custom_key" ON "supplier_reminders"("organization_id", "custom_supplier_id");
CREATE UNIQUE INDEX "supplier_reminders_org_key" ON "supplier_reminders"("organization_id", "supplier_org_id");

ALTER TABLE "supplier_reminders" ADD CONSTRAINT "supplier_reminders_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_reminders" ADD CONSTRAINT "supplier_reminders_custom_supplier_fkey" FOREIGN KEY ("custom_supplier_id", "organization_id") REFERENCES "custom_suppliers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1).
ALTER TABLE "supplier_reminders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supplier_reminders" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "supplier_reminders" USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "supplier_reminders" TO manorg_app;
  END IF;
END $$;
