-- Decided 2026-12-29 (owner, issue 167): a store keeps what it owes a Manual supplier. Additive:
-- three empty columns and one new table.

-- The day the store starts keeping track, and what it owed at the start of that day (negative: the
-- supplier owed the store). Empty: not kept, so nothing shows as owed.
ALTER TABLE "custom_suppliers" ADD COLUMN "money_from" DATE;
ALTER TABLE "custom_suppliers" ADD COLUMN "opening_balance" INTEGER NOT NULL DEFAULT 0;

-- Pieces that count as owed: what came, or what the store corrected the invoice to afterwards.
ALTER TABLE "custom_supplier_order_lines" ADD COLUMN "billed_pieces" INTEGER;

CREATE TABLE "custom_supplier_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "paid_on" DATE NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'transfer',
    "note" TEXT,
    "proof_key" TEXT,
    "idempotency_key" TEXT,
    "created_by" UUID NOT NULL,
    "removed_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_supplier_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "custom_supplier_payments_amount_check" CHECK ("amount" > 0)
);

CREATE UNIQUE INDEX "custom_supplier_payments_id_organization_id_key" ON "custom_supplier_payments"("id", "organization_id");
CREATE UNIQUE INDEX "custom_supplier_payments_organization_id_idempotency_key_key" ON "custom_supplier_payments"("organization_id", "idempotency_key");
CREATE INDEX "custom_supplier_payments_organization_id_supplier_id_paid_on_idx" ON "custom_supplier_payments"("organization_id", "supplier_id", "paid_on");

ALTER TABLE "custom_supplier_payments" ADD CONSTRAINT "custom_supplier_payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "custom_supplier_payments" ADD CONSTRAINT "custom_supplier_payments_supplier_id_organization_id_fkey" FOREIGN KEY ("supplier_id", "organization_id") REFERENCES "custom_suppliers"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1).
ALTER TABLE "custom_supplier_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "custom_supplier_payments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "custom_supplier_payments" USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_supplier_payments" TO manorg_app;
  END IF;
END $$;
