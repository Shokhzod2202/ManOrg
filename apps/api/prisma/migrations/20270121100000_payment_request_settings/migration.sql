-- Decided 2026-12-10 (owner): a distributor asks stores for payment after each delivery and
-- reminds them on a schedule. One row is the distributor's default (contractor_org_id null);
-- a row per store overrides it while "custom" is on. Additive only.
CREATE TABLE "payment_request_settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "contractor_org_id" UUID,
    "custom" BOOLEAN NOT NULL DEFAULT true,
    "after_delivery" BOOLEAN NOT NULL DEFAULT true,
    "reminder" TEXT NOT NULL DEFAULT 'off',
    "reminder_weekday" SMALLINT NOT NULL DEFAULT 1,
    "reminder_time" TEXT NOT NULL DEFAULT '10:00',
    "reminder_days" SMALLINT NOT NULL DEFAULT 7,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_request_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_request_settings_reminder_check" CHECK ("reminder" IN ('off', 'weekly', 'days_after')),
    CONSTRAINT "payment_request_settings_weekday_check" CHECK ("reminder_weekday" BETWEEN 0 AND 6),
    CONSTRAINT "payment_request_settings_days_check" CHECK ("reminder_days" BETWEEN 1 AND 60),
    CONSTRAINT "payment_request_settings_time_check" CHECK ("reminder_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
CREATE UNIQUE INDEX "payment_request_settings_org_store_key"
  ON "payment_request_settings" ("organization_id", "contractor_org_id") NULLS NOT DISTINCT;
ALTER TABLE "payment_request_settings" ADD CONSTRAINT "payment_request_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_request_settings" ADD CONSTRAINT "payment_request_settings_contractor_org_id_fkey" FOREIGN KEY ("contractor_org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_request_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_request_settings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payment_request_settings"
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'manorg_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "payment_request_settings" TO manorg_app;
  END IF;
END $$;

-- The day a store was last reminded to pay, so a reminder goes out once a day at most.
ALTER TABLE "contractor_links" ADD COLUMN "payment_reminded_on" DATE;
