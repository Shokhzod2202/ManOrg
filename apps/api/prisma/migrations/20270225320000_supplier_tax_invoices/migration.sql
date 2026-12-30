-- Decided 2026-12-29 (owner, issue 167): the store keeps the tax invoices its suppliers issued on
-- Hometax and compares them with what it paid. Kept for tracking only; nothing is issued. Additive:
-- one new table.

CREATE TABLE "supplier_tax_invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "custom_supplier_id" UUID,
    "supplier_org_id" UUID,
    "issued_on" DATE NOT NULL,
    "supply_amount" INTEGER NOT NULL,
    "vat" INTEGER NOT NULL DEFAULT 0,
    "approval_number" TEXT,
    "note" TEXT,
    "file_key" TEXT,
    "created_by" UUID NOT NULL,
    "removed_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_tax_invoices_pkey" PRIMARY KEY ("id"),
    -- From a Manual supplier or a connected one, never both.
    CONSTRAINT "supplier_tax_invoices_supplier_check" CHECK (num_nonnulls("custom_supplier_id", "supplier_org_id") = 1)
);

CREATE UNIQUE INDEX "supplier_tax_invoices_id_organization_id_key" ON "supplier_tax_invoices"("id", "organization_id");
CREATE INDEX "supplier_tax_invoices_organization_id_issued_on_idx" ON "supplier_tax_invoices"("organization_id", "issued_on");
-- Hometax gives every invoice its own number, so the same one is never kept twice.
CREATE UNIQUE INDEX "supplier_tax_invoices_approval_number_key" ON "supplier_tax_invoices"("organization_id", "approval_number") WHERE "removed_at" IS NULL AND "approval_number" IS NOT NULL;

ALTER TABLE "supplier_tax_invoices" ADD CONSTRAINT "supplier_tax_invoices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_tax_invoices" ADD CONSTRAINT "supplier_tax_invoices_custom_supplier_fkey" FOREIGN KEY ("custom_supplier_id", "organization_id") REFERENCES "custom_suppliers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1).
ALTER TABLE "supplier_tax_invoices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supplier_tax_invoices" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "supplier_tax_invoices" USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "supplier_tax_invoices" TO manorg_app;
  END IF;
END $$;
