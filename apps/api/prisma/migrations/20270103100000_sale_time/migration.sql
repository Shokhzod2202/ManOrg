-- Decided 2026-12-10 (owner): sales can be recorded for an earlier day and time (moving a store's
-- history in from its POS), and sales recorded with the wrong time can be moved to the right one.
-- Additive only.
--
-- occurred_at: when the sale (or write-off) really happened, when it is not when it was recorded.
--   NULL means created_at. created_at always stays the moment the server recorded it.
-- occurred_time_known: false when only the day is known (a daily total); such sales count on
--   their day but not in the by-hour report.
ALTER TABLE "stock_movements" ADD COLUMN "occurred_at" TIMESTAMPTZ(3);
ALTER TABLE "stock_movements" ADD COLUMN "occurred_time_known" BOOLEAN NOT NULL DEFAULT true;
CREATE INDEX "stock_movements_organization_id_kind_occurred_at_idx"
  ON "stock_movements" ("organization_id", "kind", "occurred_at");
CREATE INDEX "stock_movements_organization_id_kind_created_at_idx"
  ON "stock_movements" ("organization_id", "kind", "created_at");

-- One import of sales (an AI agent or a person bringing in a day from the POS). Its key makes a
-- repeated import of the same day a no-op instead of counting the sales twice.
CREATE TABLE "sale_imports" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "actor_id" UUID NOT NULL,
    "line_count" INTEGER NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_imports_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_imports_organization_id_key_key" ON "sale_imports" ("organization_id", "key");
ALTER TABLE "sale_imports" ADD CONSTRAINT "sale_imports_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sale_imports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sale_imports" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "sale_imports"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT ON "sale_imports" TO manorg_app;
    REVOKE UPDATE, DELETE ON "sale_imports" FROM manorg_app;
    -- The stock ledger stays append-only: only the time a movement happened may be corrected
    -- (each correction is audited with the old and new time); quantities never change.
    GRANT UPDATE ("occurred_at", "occurred_time_known") ON "stock_movements" TO manorg_app;
  END IF;
END $$;
