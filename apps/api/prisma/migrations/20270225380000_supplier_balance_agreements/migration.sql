-- Decided 2026-12-29 (owner, issue 167): what a store owes carries over to the supplier that looks
-- after its page only when both sides confirm the same amount. Additive: one new table.

CREATE TABLE "supplier_balance_agreements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    -- The store.
    "organization_id" UUID NOT NULL,
    "access_id" UUID NOT NULL,
    "supplier_org_id" UUID NOT NULL,
    -- What was owed at the end of this day; negative when the store paid ahead.
    "as_of" DATE NOT NULL,
    "amount" INTEGER NOT NULL,
    -- 'proposed', 'agreed' or 'replaced' (the other amount came back).
    "status" TEXT NOT NULL DEFAULT 'proposed',
    "proposed_by_org_id" UUID NOT NULL,
    "proposed_by" UUID NOT NULL,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_balance_agreements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "supplier_balance_agreements_status_check" CHECK ("status" IN ('proposed', 'agreed', 'replaced')),
    CONSTRAINT "supplier_balance_agreements_side_check" CHECK ("proposed_by_org_id" IN ("organization_id", "supplier_org_id"))
);

CREATE INDEX "supplier_balance_agreements_access_id_created_at_idx" ON "supplier_balance_agreements"("access_id", "created_at");
-- One open amount at a time.
CREATE UNIQUE INDEX "supplier_balance_agreements_open_key" ON "supplier_balance_agreements"("access_id") WHERE "status" = 'proposed';

ALTER TABLE "supplier_balance_agreements" ADD CONSTRAINT "supplier_balance_agreements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_balance_agreements" ADD CONSTRAINT "supplier_balance_agreements_supplier_org_id_fkey" FOREIGN KEY ("supplier_org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "supplier_balance_agreements" ADD CONSTRAINT "supplier_balance_agreements_access_fkey" FOREIGN KEY ("access_id", "organization_id") REFERENCES "custom_supplier_access"("id", "organization_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security (CLAUDE.md rule 1): both sides, and nobody else.
ALTER TABLE "supplier_balance_agreements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supplier_balance_agreements" FORCE ROW LEVEL SECURITY;
CREATE POLICY both_sides ON "supplier_balance_agreements"
  USING (organization_id = app_current_org() OR supplier_org_id = app_current_org())
  WITH CHECK (organization_id = app_current_org() OR supplier_org_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "supplier_balance_agreements" TO manorg_app;
  END IF;
END $$;
