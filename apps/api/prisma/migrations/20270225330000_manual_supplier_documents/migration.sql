-- Decided 2026-12-29 (owner, issue 167): a Manual supplier gets the Documents tab a connected one
-- has: its business details and its documents, kept by the store. Additive.

ALTER TABLE "custom_suppliers" ADD COLUMN "business_number" TEXT;
ALTER TABLE "custom_suppliers" ADD COLUMN "representative" TEXT;
ALTER TABLE "custom_suppliers" ADD COLUMN "address" TEXT;
ALTER TABLE "custom_suppliers" ADD COLUMN "invoice_email" TEXT;

CREATE TABLE "custom_supplier_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "valid_until" DATE,
    "archived_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_supplier_documents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "custom_supplier_documents_id_organization_id_key" ON "custom_supplier_documents"("id", "organization_id");
CREATE INDEX "custom_supplier_documents_organization_id_supplier_id_idx" ON "custom_supplier_documents"("organization_id", "supplier_id");

ALTER TABLE "custom_supplier_documents" ADD CONSTRAINT "custom_supplier_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_documents" ADD CONSTRAINT "custom_supplier_documents_supplier_id_organization_id_fkey" FOREIGN KEY ("supplier_id", "organization_id") REFERENCES "custom_suppliers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1).
ALTER TABLE "custom_supplier_documents" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "custom_supplier_documents" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "custom_supplier_documents" USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_supplier_documents" TO manorg_app;
  END IF;
END $$;
