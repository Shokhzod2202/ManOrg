-- Decided 2026-12-24 (owner, decision 2): when a person approves a transfer and the bank's
-- deposit name did not match the client, the store remembers that bank name for the client, so the
-- next transfer from the same account is matched on its own. An admin can forget a name (kept,
-- marked forgotten). Additive: one new table with RLS.
CREATE TABLE "client_bank_names" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'manual_approval',
    "bank_sms_message_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "forgotten_at" TIMESTAMPTZ(3),
    "forgotten_by" UUID,
    CONSTRAINT "client_bank_names_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "client_bank_names_source_check" CHECK ("source" IN ('manual_approval'))
);

CREATE UNIQUE INDEX "client_bank_names_live_key"
  ON "client_bank_names" ("organization_id", "user_id", "normalized")
  WHERE "forgotten_at" IS NULL;
CREATE INDEX "client_bank_names_organization_id_user_id_idx"
  ON "client_bank_names" ("organization_id", "user_id");

ALTER TABLE "client_bank_names" ADD CONSTRAINT "client_bank_names_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "client_bank_names" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "client_bank_names" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "client_bank_names"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "client_bank_names" TO manorg_app;
    REVOKE DELETE ON "client_bank_names" FROM manorg_app;
  END IF;
END $$;
