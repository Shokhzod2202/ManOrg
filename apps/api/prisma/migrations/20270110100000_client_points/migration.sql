-- Decided 2026-12-10 (owner): clients collect points on purchases; each store turns it on and
-- sets the rate in Handheld checkout settings. Additive.
ALTER TABLE "checkout_settings" ADD COLUMN "points_enabled" BOOLEAN NOT NULL DEFAULT false;
-- Points per 100 won paid, in hundredths of a percent: 100 = 1%.
ALTER TABLE "checkout_settings" ADD COLUMN "points_rate_bp" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "checkout_settings" ADD CONSTRAINT "checkout_settings_points_rate_bp_check"
  CHECK (points_rate_bp BETWEEN 1 AND 2000);

-- Append-only: a balance is the sum of its rows.
CREATE TABLE "point_ledger" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "purchase_id" UUID,
    "actor_id" UUID NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "point_ledger_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "point_ledger_kind_check" CHECK (kind IN ('earn', 'reverse', 'adjust'))
);
CREATE INDEX "point_ledger_organization_id_user_id_idx" ON "point_ledger"("organization_id", "user_id");
CREATE INDEX "point_ledger_user_id_idx" ON "point_ledger"("user_id");
-- One earn and one reversal per purchase at most.
CREATE UNIQUE INDEX "point_ledger_purchase_kind"
  ON "point_ledger" ("purchase_id", "kind") WHERE purchase_id IS NOT NULL;
ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_organization_id_fkey"
  FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_purchase_id_fkey"
  FOREIGN KEY ("purchase_id") REFERENCES "client_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "point_ledger" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "point_ledger" FORCE ROW LEVEL SECURITY;
CREATE POLICY store_or_client ON "point_ledger"
  USING (organization_id = app_current_org() OR user_id = app_current_user())
  WITH CHECK (organization_id = app_current_org() OR user_id = app_current_user());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT ON "point_ledger" TO manorg_app;
    REVOKE UPDATE, DELETE ON "point_ledger" FROM manorg_app;
  END IF;
END $$;
